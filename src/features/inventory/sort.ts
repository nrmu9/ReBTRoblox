import { callApiWith, orNull } from "@/api"
import { readPage, str, withId, type Page } from "@/api/check"
import { awarded } from "@/api/cache"
import { html } from "@/dom/html"
import { req } from "@/dom/query"
import { injectScript } from "@/platform/messaging"
import { flag, pageEvent } from "@/platform/pageEvents"
import { SETTINGS } from "@/platform/settings"
import { defineFeature, type FeatureContext } from "@/runtime/define"
import { formatNumber } from "@/util"
import { clockFormat } from "@/util/clock"
import { delay } from "@/util/delay"
import {
	ITEM_SORTS,
	SORT_LABELS,
	SORT_SETTINGS,
	answerKeys,
	formatObtained,
	isItemSort,
	listKey,
	needsWholeList,
	parseListUrl,
	type ItemList,
	type ItemSort,
	type ItemsPage,
} from "@/features/inventory/sortOrder"
import { assertNever } from "@/util/never"
import { asBadgeIds, asUserId, type BadgeId, toUserId, type UserId } from "@/api/ids"

// Sorting by name needs the whole list. Past MAX_PAGES only the newest are sorted.
const PAGE_SIZE = 100
const MAX_PAGES = 10
const PAGE_GAP = 400

const HEADER = ":is(#inventory-container, #favorites-container) .current-items > .container-header"

interface WholeList {
	items: unknown[]
	/** The cursor past the loaded pages, or "" at the end. */
	next: string
}

const wholeLists = new Map<string, Promise<WholeList | null>>()

// Roblox's page gets these items back, so they stay as Roblox sent them.
const whole = (key: string, keys?: ReturnType<typeof answerKeys>) => (json: unknown) =>
	readPage(json, withId(key), keys)
const byId = whole("id")

const pageOf = (list: ItemList, cursor: string): Promise<Page<unknown>> | null => {
	const { typeId } = list
	// ItemList comes from a file inject.js shares, which stays clear of ids.ts.
	const userId = toUserId(list.userId)
	const limit = PAGE_SIZE

	switch (list.kind) {
		case "assets":
			return typeId
				? callApiWith(
						"inventory.ofType",
						{ userId, assetTypeId: typeId, limit, cursor },
						whole("userAssetId"),
					)
				: null
		case "badges":
			return callApiWith("badges.ofUser", { userId, limit, sortOrder: "Desc", cursor }, byId)
		case "bundles":
			return typeId
				? callApiWith(
						"catalog.userBundlesOfType",
						{ userId, bundleType: typeId, limit, cursor },
						byId,
					)
				: callApiWith("catalog.userBundles", { userId, limit, cursor }, byId)
		case "favoriteAssets":
			return typeId
				? callApiWith("catalog.favorites", { userId, assetType: typeId, limit, cursor }, byId)
				: null
		case "favoriteBundles":
			return typeId
				? callApiWith(
						"catalog.favoriteBundles",
						{ userId, bundleType: typeId, limit, cursor },
						whole("id", answerKeys(list.kind)),
					)
				: null
		case "favoriteGames":
			return callApiWith("games.favorites", { userId, limit, sortOrder: "Desc", cursor }, byId)
		default:
			return assertNever(list.kind)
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
		// Failures aren't cached so the next call retries.
		void found.then((whole) => whole ?? wholeLists.delete(key))
	}

	return found
}

const showBadgeDates = async (userId: UserId, badgeIds: readonly BadgeId[]) => {
	const dates: Record<string, string> = {}

	for (const [badgeId, date] of await awarded.getMany(userId, badgeIds)) {
		if (date) {
			dates[`badge:${badgeId}`] = date
		}
	}

	if (Object.keys(dates).length) {
		injectScript.call("inventoryDates", dates)
	}
}

type OnList = (url: string, whole: boolean) => void

export const inventoryListEvent = pageEvent("inventoryList", str, flag)
const inventoryBadgeDatesEvent = pageEvent("inventoryBadgeDates", asUserId, asBadgeIds)

let onList: OnList | null = null
let listening = false

// Page events can't be unlistened. One listener per page load hands them to the latest run.
const listenOnce = () => {
	if (listening) {
		return
	}

	listening = true
	injectScript.listen(inventoryListEvent, (url, whole) => onList?.(url, whole))
	injectScript.listen(inventoryBadgeDatesEvent, (userId, ids) => void showBadgeDates(userId, ids))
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

	// The page world reloads the list with a hashchange. The flag tells it apart from a real one.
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
		const found = parseListUrl(url)

		if (ctx.signal.aborted || !found) {
			return
		}

		list = found
		listWhole = whole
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

	// The page world puts dates on cards. Roblox reuses cards for other items, so the date is watched.
	const showDate = (line: HTMLElement) => {
		const shown = formatObtained(line.getAttribute("data-btr-obtained") ?? "", clockFormat())

		if (line.textContent !== (shown?.text ?? "")) {
			line.textContent = shown?.text ?? ""
		}

		line.title = shown?.title ?? ""
	}

	const dateChanges = new MutationObserver((records) => {
		for (const record of records) {
			if (record.target instanceof HTMLElement) {
				showDate(record.target)
			}
		}
	})

	ctx.watch("div.btr-item-obtained", (line) => {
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

/** The same menu on favorites. Roblox keeps no date for a favorite. */
export const favoritesSortFeature = defineFeature({
	id: "favoritesSort",
	pages: "favorites",
	page: { name: "inventorySort", eager: true },
	live: false,
	run: (ctx) => initSort(ctx, "favorites"),
})
