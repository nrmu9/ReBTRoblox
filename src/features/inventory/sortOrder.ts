import { dateFormat } from "@/util/date"
import { asRecord } from "@/api/check"
import { isOneOf } from "@/platform/pageInput"

// The page world imports this file too. Code only the content script needs belongs elsewhere to stay out of inject.js.

export type ItemsPage = "inventory" | "favorites"

export const ITEM_SORTS = ["newest", "oldest", "nameAsc", "nameDesc"] as const
export type ItemSort = (typeof ITEM_SORTS)[number]

export const SORT_LABELS: Record<ItemsPage, Record<ItemSort, string>> = {
	inventory: {
		newest: "Recently Obtained",
		oldest: "Oldest Obtained",
		nameAsc: "Name (A-Z)",
		nameDesc: "Name (Z-A)",
	},
	favorites: {
		newest: "Recently Favorited",
		oldest: "Oldest Favorited",
		nameAsc: "Name (A-Z)",
		nameDesc: "Name (Z-A)",
	},
}

export const SORT_SETTINGS = {
	inventory: "inventory.inventorySort",
	favorites: "inventory.favoritesSort",
} as const satisfies Record<ItemsPage, string>

export const isItemSort = (value: unknown): value is ItemSort => isOneOf(value, ITEM_SORTS)

const ITEMS_PATH = /^(?:\/[a-z]{2}(?:-[a-z]{2,3})?)?\/users\/(?:\d+\/)?(inventory|favorites)\/?$/i

export const itemsPageOf = (pathname: string): ItemsPage | null => {
	const kind = pathname.match(ITEMS_PATH)?.[1]?.toLowerCase()
	return kind === "inventory" || kind === "favorites" ? kind : null
}

/** The lists Roblox requests on the inventory and favorites pages. */
export type ListKind =
	"assets" | "badges" | "bundles" | "favoriteAssets" | "favoriteBundles" | "favoriteGames"

export interface ItemList {
	kind: ListKind
	userId: number
	/** The asset or bundle type when the list holds only one. */
	typeId: number | null
	cursor: string
}

const LISTS: readonly { host: string; path: RegExp; kind: ListKind }[] = [
	{ host: "inventory.roblox.com", path: /^\/v2\/users\/(\d+)\/inventory\/(\d+)$/, kind: "assets" },
	{ host: "badges.roblox.com", path: /^\/v1\/users\/(\d+)\/badges$/, kind: "badges" },
	{ host: "catalog.roblox.com", path: /^\/v1\/users\/(\d+)\/bundles(?:\/(\d+))?$/, kind: "bundles" },
	{
		host: "catalog.roblox.com",
		path: /^\/v1\/favorites\/users\/(\d+)\/favorites\/(\d+)\/assets$/,
		kind: "favoriteAssets",
	},
	{
		host: "catalog.roblox.com",
		path: /^\/v1\/favorites\/users\/(\d+)\/favorites\/(\d+)\/bundles$/,
		kind: "favoriteBundles",
	},
	{ host: "games.roblox.com", path: /^\/v2\/users\/(\d+)\/favorite\/games$/, kind: "favoriteGames" },
]

export const parseListUrl = (href: string, base?: string): ItemList | null => {
	let url: URL

	try {
		url = new URL(href, base)
	} catch {
		return null
	}

	for (const { host, path, kind } of LISTS) {
		const match = url.hostname === host ? path.exec(url.pathname) : null
		const userId = Number(match?.[1])

		if (match && Number.isSafeInteger(userId) && userId > 0) {
			const typeId = match[2] ? Number(match[2]) : null
			return { kind, userId, typeId, cursor: url.searchParams.get("cursor") ?? "" }
		}
	}

	return null
}

/** Where each list's answer holds its items and the next cursor. */
export const answerKeys = (kind: ListKind): { items: string; next: string } =>
	kind === "favoriteBundles"
		? { items: "favorites", next: "nextCursor" }
		: { items: "data", next: "nextPageCursor" }

export const listKey = (list: ItemList): string => `${list.kind}:${list.userId}:${list.typeId ?? ""}`

// Favorites refuse sortOrder=Asc, so their oldest first needs the whole list.
const OLDEST_FIRST_KINDS: ReadonlySet<ListKind> = new Set(["assets", "badges", "bundles"])

export const needsWholeList = (sort: ItemSort, kind: ListKind): boolean =>
	sort === "nameAsc" || sort === "nameDesc" || (sort === "oldest" && !OLDEST_FIRST_KINDS.has(kind))

/** Rewrites Roblox's request to ask for the oldest first where the list allows it. */
export const withSortOrder = (href: string, kind: ListKind, sort: ItemSort): string => {
	if (sort !== "oldest" || !OLDEST_FIRST_KINDS.has(kind)) {
		return href
	}

	try {
		const url = new URL(href)
		url.searchParams.set("sortOrder", "Asc")
		return url.href
	} catch {
		return href
	}
}

/** Each copy of an asset has its own userAssetId; everything else is one per id. */
export const itemKey = (item: unknown): string | null => {
	const record = asRecord(item)
	const id = record?.["userAssetId"] ?? record?.["id"]
	return typeof id === "number" || (typeof id === "string" && id) ? String(id) : null
}

export const itemName = (item: unknown): string => {
	const record = asRecord(item)
	const name = record?.["assetName"] ?? record?.["displayName"] ?? record?.["name"]
	return typeof name === "string" ? name : ""
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

/** Expects the items newest first, as fetched. */
export const sortWholeList = <T>(items: readonly T[], sort: ItemSort): T[] => {
	switch (sort) {
		case "oldest":
			return items.toReversed()
		case "nameAsc":
			return items.toSorted((a, b) => collator.compare(itemName(a), itemName(b)))
		case "nameDesc":
			return items.toSorted((a, b) => collator.compare(itemName(b), itemName(a)))
		default:
			return [...items]
	}
}

/** Roblox shuffles the pages of other people's lists. */
export const inListOrder = <T>(items: readonly T[], ranks: ReadonlyMap<string, number>): readonly T[] => {
	const rankOf = (item: T) => ranks.get(itemKey(item) ?? "") ?? Number.MAX_SAFE_INTEGER

	let previous = -Infinity

	for (const item of items) {
		const rank = rankOf(item)

		if (previous > rank) {
			return items.toSorted((a, b) => rankOf(a) - rankOf(b))
		}

		previous = rank
	}

	return items
}

export interface ShownDate {
	text: string
	title: string
}

export const formatObtained = (iso: string, clock: string): ShownDate | null => {
	const date = new Date(iso)

	if (!iso || Number.isNaN(date.getTime())) {
		return null
	}

	return {
		text: dateFormat(date, "MMM D, YYYY"),
		title: `Obtained ${dateFormat(date, `MMM D, YYYY, ${clock}`)}`,
	}
}

/** Changes only the case of the category in the hash, which makes Roblox's page load the list again. */
export const recasedHash = (hash: string): string | null => {
	const match = hash.match(/^#!\/(.+)$/)
	const parts = match?.[1]?.split("/")
	const last = parts?.at(-1)

	if (!parts || !last) {
		return null
	}

	let name: string

	try {
		name = decodeURIComponent(last)
	} catch {
		return null
	}

	const recased =
		name === name.toLowerCase() ? name.charAt(0).toUpperCase() + name.slice(1) : name.toLowerCase()

	if (recased === name) {
		return null
	}

	parts[parts.length - 1] = encodeURIComponent(recased)
	return `#!/${parts.join("/")}`
}
