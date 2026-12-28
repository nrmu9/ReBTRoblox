import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR, type PageRequest } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { answerChanged } from "@/pageWorld/shape"
import { reactHook, type GlobalState } from "@/pageWorld/react"
import { settingValue } from "@/pageWorld/state"
import { fields, isElement, str } from "@/pageWorld/types"
import {
	SORT_SETTINGS,
	answerKeys,
	inListOrder,
	isItemSort,
	itemKey,
	itemsPageOf,
	listKey,
	needsWholeList,
	parseListUrl,
	recasedHash,
	sortWholeList,
	withSortOrder,
	type ItemList,
	type ItemSort,
	type ItemsPage,
} from "@/features/inventory/sortOrder"
import { readUnknown } from "@/util/unknown"

interface ListProps {
	assets: unknown
	assetsPager: unknown
	currentData: unknown
}

interface CardProps {
	item: unknown
	layoutData: unknown
	isPlaceItem: unknown
	/** The item as its list sent it, set by the list's hook. */
	btrItem?: unknown
}

interface WholeList {
	items: unknown[]
	/** Where Roblox's own pages carry on past the ones loaded, or "". */
	next: string
}

// Asked for again after this long, in case Roblox's page no longer reloads on its hash.
const RELOAD_FALLBACK = 4000

let page: ItemsPage = "inventory"
let current: { list: ItemList; url: string; whole: boolean } | null = null
let nextRank = 0
let reloadTimer: ReturnType<typeof setTimeout> | undefined
let datesTimer: ReturnType<typeof setTimeout> | undefined

const ranks = new Map<string, number>()
const wholeLists = new Map<string, WholeList>()
const ordered = new WeakMap<object, readonly unknown[]>()
const asked = new Set<number>()
const pendingBadges: number[] = []
let badgeDates: GlobalState<Record<string, string>> | null = null

const isOn = () =>
	settingValue("inventory.enabled") !== false && settingValue("inventory.sortAndDates") !== false

const currentSort = (): ItemSort => {
	const value = settingValue(SORT_SETTINGS[page])
	return isItemSort(value) ? value : "newest"
}

const announce = () => {
	if (current) {
		contentScript.send("inventoryList", current.url, current.whole)
	}
}

const onListRequest = (request: PageRequest) => {
	if (request.method.toUpperCase() !== "GET" || !isOn()) {
		return
	}

	const list = parseListUrl(request.url, location.href)

	if (!list) {
		return
	}

	const sort = currentSort()
	const first = !list.cursor
	const whole = first && needsWholeList(sort, list.kind) ? wholeLists.get(listKey(list)) : undefined

	request.url = withSortOrder(request.url, list.kind, sort)

	const shown = first ? { list, url: request.url, whole: !!whole } : null

	if (shown) {
		clearTimeout(reloadTimer)
		ranks.clear()
		nextRank = 0
		current = shown
	}

	request.onResponse.push((json) => {
		const answer = fields(json)
		const keys = answerKeys(list.kind)
		const data = answer?.[keys.items]

		if (!Array.isArray(data)) {
			answerChanged(request, "inventorySort", "item list")
		} else if (answer) {
			let items = data

			if (whole) {
				items = answer[keys.items] = sortWholeList(whole.items, sort)
				answer[keys.next] = whole.next || null
			} else if (shown && !answer[keys.next]) {
				// One page holds them all, so there's nothing more to load.
				shown.whole = true

				if (needsWholeList(sort, list.kind)) {
					items = answer[keys.items] = sortWholeList(data, sort)
				}
			}

			for (const item of items) {
				const key = itemKey(item)

				if (key && !ranks.has(key)) {
					ranks.set(key, nextRank++)
				}
			}
		}

		if (shown && shown === current) {
			announce()
		}
	})
}

const inOrder = (assets: unknown[]): readonly unknown[] => {
	let list = ordered.get(assets)

	// The same array each render, or Roblox's details effect would ask for its items again.
	if (!list) {
		list = inListOrder(assets, ranks)
		ordered.set(assets, list)
	}

	return list
}

const askBadgeDates = (assets: readonly unknown[]) => {
	if (current?.list.kind !== "badges") {
		return
	}

	const userId = current.list.userId

	const ids = assets
		.map((item) => fields(item)?.["id"])
		.filter((id): id is number => typeof id === "number" && !asked.has(id))

	if (!ids.length) {
		return
	}

	for (const id of ids) {
		asked.add(id)
		pendingBadges.push(id)
	}

	clearTimeout(datesTimer)
	datesTimer = setTimeout(() => contentScript.send("inventoryBadgeDates", userId, pendingBadges.splice(0)))
}

const obtainedOf = (item: unknown, dates: Record<string, string>): string => {
	const record = fields(item)

	if (current?.list.kind === "assets") {
		return str(record?.["created"]) ?? ""
	}

	if (current?.list.kind === "badges") {
		return dates[`badge:${String(record?.["id"])}`] ?? ""
	}

	return ""
}

// The content script writes the date in, formatted with the user's clock setting.
const addDate = (card: unknown, item: unknown, dates: Record<string, string>) => {
	const obtained = obtainedOf(item, dates)
	const box =
		obtained &&
		reactHook.queryElement(
			card,
			(elem) => !!str(elem.props.className)?.includes("item-card-container"),
			3,
		)

	if (!obtained || !box) {
		return
	}

	const children = box.props.children
	const list = Array.isArray(children) ? children : (box.props.children = children ? [children] : [])

	list.push(
		reactHook.createElement("div", {
			key: "btr-obtained",
			className: "text-overflow item-card-label btr-item-obtained",
			"data-btr-obtained": obtained,
			dangerouslySetInnerHTML: { __html: "" },
		}),
	)
}

const reloadList = () => {
	const hash = recasedHash(location.hash)

	clearTimeout(reloadTimer)

	if (!hash) {
		location.reload()
		return
	}

	const oldURL = location.href
	history.replaceState(readUnknown(history, "state"), "", hash)
	window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }))

	reloadTimer = setTimeout(() => location.reload(), RELOAD_FALLBACK)
}

export const inventorySortFunctions = {
	inventorySort: () => {
		const found = itemsPageOf(location.pathname)

		if (!found) {
			return
		}

		page = found
		badgeDates = reactHook.createGlobalState({})
		hijackXHR(onListRequest)

		reactHook.hijackConstructor<ListProps>(
			(props) => "assets" in props && "assetsPager" in props && "currentData" in props,
			(target, thisArg, args) => {
				const assets = args[0].assets

				if (!isOn() || !Array.isArray(assets)) {
					return target.apply(thisArg, args)
				}

				const sorted = inOrder(assets)
				askBadgeDates(sorted)
				args[0] = { ...args[0], assets: sorted }

				const result = target.apply(thisArg, args)
				const list = reactHook.queryElement(result, (elem) => elem.props.id === "assetsItems", 6)
				const cards = list?.props.children

				// Roblox's details replace each item without its dates, so cards get the one it had.
				if (Array.isArray(cards)) {
					cards.forEach((card, index) => {
						if (isElement(card)) {
							card.props["btrItem"] = sorted[index]
						}
					})
				}

				return result
			},
		)

		reactHook.hijackConstructor<CardProps>(
			(props) => "item" in props && "layoutData" in props && "isPlaceItem" in props,
			(target, thisArg, args) => {
				// Every render, so the card's hooks stay in the same order.
				const dates = badgeDates ? reactHook.useGlobalState(badgeDates) : {}
				const result = target.apply(thisArg, args)

				if (isOn() && isElement(result)) {
					addDate(result, args[0].btrItem ?? args[0].item, dates)
				}

				return result
			},
		)
	},

	/** For a content script that started after the list was asked for. */
	inventorySortHello: () => announce(),

	inventorySortWhole: (key: string, items: unknown[], next: string) => {
		if (typeof key === "string" && Array.isArray(items)) {
			wholeLists.set(key, { items, next: typeof next === "string" ? next : "" })
		}
	},

	inventorySortReload: () => reloadList(),

	inventoryDates: (dates: Record<string, string>) => {
		if (badgeDates && fields(dates)) {
			badgeDates.set({ ...badgeDates.value, ...dates })
		}
	},
} satisfies InjectedTable
