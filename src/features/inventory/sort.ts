import { api, orNull } from "@/api"
import type { Page } from "@/api/check"
import { inBatches } from "@/api/helpers"
import { html } from "@/dom/html"
import { req } from "@/dom/query"
import { injectScript } from "@/platform/messaging"
import { isId } from "@/platform/pageInput"
import { SETTINGS } from "@/platform/settings"
import { defineFeature, type FeatureContext } from "@/runtime/define"
import { formatNumber } from "@/util"
import { clockFormat } from "@/util/clock"
import { delay } from "@/util/delay"
import {
	ITEM_SORTS,
	SORT_LABELS,
	SORT_SETTINGS,
	formatObtained,
	isItemSort,
	listKey,
	needsWholeList,
	parseListUrl,
	type ItemList,
	type ItemSort,
	type ItemsPage,
} from "@/features/inventory/sortOrder"

// Sorting by name needs the whole list; past this many pages, only the newest are sorted.
const PAGE_SIZE = 100
const MAX_PAGES = 10
const PAGE_GAP = 400

const AWARDED_BATCH = 100

const HEADER = ":is(#inventory-container, #favorites-container) .current-items > .container-header"

interface WholeList {
	items: unknown[]
	/** Where the list carries on past the pages loaded, or "". */
	next: string
}

const wholeLists = new Map<string, Promise<WholeList | null>>()
const askedBadges = new Set<string>()

const pageOf = (list: ItemList, cursor: string): Promise<Page<unknown>> | null => {
	const { userId, typeId } = list
	const limit = PAGE_SIZE

	switch (list.kind) {
		case "assets":
			return typeId ? api.inventory.ofType({ userId, assetTypeId: typeId, limit, cursor }) : null
		case "badges":
			return api.badges.ofUser({ userId, limit, sortOrder: "Desc", cursor })
		case "bundles":
			return typeId
				? api.catalog.userBundlesOfType({ userId, bundleType: typeId, limit, cursor })
				: api.catalog.userBundles({ userId, limit, cursor })
		case "favoriteAssets":
			return typeId ? api.catalog.favorites({ userId, assetType: typeId, limit, cursor }) : null
		case "favoriteBundles":
			return typeId ? api.catalog.favoriteBundles({ userId, bundleType: typeId, limit, cursor }) : null
		case "favoriteGames":
			return api.games.favorites({ userId, limit, sortOrder: "Desc", cursor })
	}
}

const fetchWhole = async (list: ItemList, onCount: (count: number) => void): Promise<WholeList | null> => {
	const items: unknown[] = []
	let cursor = ""

	for (let read = 0; read < MAX_PAGES; read++) {
		if (read) {
			await delay(PAGE_GAP)
		}

		const asked = pageOf(list, cursor)
		const page = asked && (await orNull(asked))

		if (!page) {
			return null
		}

		items.push(...page.items)
		onCount(items.length)

		// The same cursor again would loop forever.
		if (!page.next || page.next === cursor) {
			return { items, next: "" }
		}

		cursor = page.next
	}

	return { items, next: cursor }
}

const wholeList = (list: ItemList, onCount: (count: number) => void) => {
	const key = listKey(list)
	let found = wholeLists.get(key)

	if (!found) {
		found = fetchWhole(list, onCount)
		wholeLists.set(key, found)
		// A failure is asked again next time rather than kept.
		void found.then((whole) => whole ?? wholeLists.delete(key))
	}

	return found
}

const showBadgeDates = async (userId: unknown, badgeIds: unknown) => {
	if (!isId(userId) || !Array.isArray(badgeIds)) {
		return
	}

	const wanted = badgeIds.filter((id) => isId(id) && !askedBadges.has(`${userId}:${id}`)) as number[]

	for (const id of wanted) {
		askedBadges.add(`${userId}:${id}`)
	}

	const awarded = await inBatches(wanted, AWARDED_BATCH, (batch) =>
		orNull(api.badges.awardedDates({ userId, badgeIds: batch })),
	)

	if (awarded.length) {
		injectScript.call(
			"inventoryDates",
			Object.fromEntries(awarded.map((entry) => [`badge:${entry.badgeId}`, entry.awardedDate])),
		)
	}
}

type OnList = (url: unknown, whole: unknown) => void

let onList: OnList | null = null
let listening = false

// Page events can't be unlistened, so each page load listens once and the latest run takes them.
const listenOnce = () => {
	if (listening) {
		return
	}

	listening = true
	injectScript.listen("inventoryList", (url, whole) => onList?.(url, whole))
	injectScript.listen("inventoryBadgeDates", (userId, ids) => void showBadgeDates(userId, ids))
}

const initSort = (ctx: FeatureContext, page: ItemsPage) => {
	const path = SORT_SETTINGS[page]
	const labels = SORT_LABELS[page]
	const handed = new Set<string>()
	let list: ItemList | null = null
	let listWhole = false
	let reloading = false

	const savedSort = (): ItemSort => {
		const value = SETTINGS.get(path)
		return isItemSort(value) ? value : "newest"
	}

	const box = html`<div class="btr-item-sort" hidden>
		<span class="btr-item-sort-status text-secondary" hidden></span>
	</div>`
	const status = req(box, ".btr-item-sort-status")

	const showStatus = (text: string) => {
		status.textContent = text
		status.hidden = !text
	}

	// Roblox's own hashchange is what loads the list again; that one is ours.
	const reload = () => {
		reloading = true

		try {
			injectScript.call("inventorySortReload")
		} finally {
			reloading = false
		}
	}

	const sortWhole = async (shown: ItemList, wasWhole: boolean) => {
		const key = listKey(shown)
		const whole = await wholeList(shown, (count) => {
			if (list === shown) {
				showStatus(`Loading items… ${formatNumber(count)}`)
			}
		})

		if (list !== shown || ctx.signal.aborted || !needsWholeList(savedSort(), shown.kind)) {
			return
		}

		if (!whole) {
			showStatus("Couldn't load every item to sort them")
			return
		}

		showStatus(whole.next ? `Only the newest ${formatNumber(whole.items.length)} are sorted` : "")

		if (!handed.has(key)) {
			handed.add(key)
			injectScript.call("inventorySortWhole", key, whole.items, whole.next)
		}

		if (!wasWhole) {
			reload()
		}
	}

	// A list that fits on Roblox's first page is sorted there, with nothing more to load.
	const loadsMore = (shown: ItemList) =>
		needsWholeList(savedSort(), shown.kind) && (!listWhole || wholeLists.has(listKey(shown)))

	const apply = (changed: boolean) => {
		if (!list) {
			return
		}

		if (loadsMore(list)) {
			void sortWhole(list, false)
		} else {
			showStatus("")

			if (changed) {
				reload()
			}
		}
	}

	onList = (url, whole) => {
		const found = typeof url === "string" ? parseListUrl(url) : null

		if (ctx.signal.aborted || !found) {
			return
		}

		list = found
		listWhole = whole === true
		box.hidden = false

		if (loadsMore(found)) {
			void sortWhole(found, listWhole)
		} else {
			showStatus("")
		}
	}

	listenOnce()

	ctx.on(window, "hashchange", () => {
		if (!reloading) {
			list = null
			box.hidden = true
		}
	})

	void import("@/ui/dropdown").then(({ dropdown }) => {
		if (ctx.signal.aborted) {
			return
		}

		const { element, select } = dropdown({
			label: "Sort items",
			size: "medium",
			className: "btr-item-sort-picker",
			choices: ITEM_SORTS.map((value) => ({ value, label: labels[value] })),
			value: savedSort(),
		})

		ctx.on(select, "change", () => {
			if (isItemSort(select.value) && select.value !== savedSort()) {
				SETTINGS.set(path, select.value)
				apply(true)
			}
		})

		box.prepend(element)
	})

	ctx.watch(HEADER, (header) => {
		if (!header.contains(box)) {
			header.querySelector(".assets-explorer-title")?.after(box)
		}
	})

	// The page world places these on cards; reused cards get another item's date.
	const showDate = (line: HTMLElement) => {
		const shown = formatObtained(line.getAttribute("data-btr-obtained") ?? "", clockFormat())

		if (line.textContent !== (shown?.text ?? "")) {
			line.textContent = shown?.text ?? ""
		}

		line.title = shown?.title ?? ""
	}

	const dateChanges = new MutationObserver((records) => {
		for (const record of records) {
			showDate(record.target as HTMLElement)
		}
	})

	ctx.watch<HTMLElement>(".btr-item-obtained", (line) => {
		showDate(line)
		dateChanges.observe(line, { attributeFilter: ["data-btr-obtained"] })
	})

	ctx.signal.addEventListener(
		"abort",
		() => {
			onList = null
			dateChanges.disconnect()
			box.remove()
		},
		{ once: true },
	)

	injectScript.call("inventorySortHello")
}

/** A sort menu on inventories, and each item's obtained date on its card. */
export const inventorySortFeature = defineFeature({
	id: "inventorySort",
	pages: "inventory",
	page: { name: "inventorySort", eager: true },
	live: false,
	run: (ctx) => initSort(ctx, "inventory"),
})

/** The same menu on favorites; Roblox keeps no date for a favorite, so there are none to show. */
export const favoritesSortFeature = defineFeature({
	id: "favoritesSort",
	pages: "favorites",
	page: { name: "inventorySort", eager: true },
	live: false,
	run: (ctx) => initSort(ctx, "favorites"),
})
