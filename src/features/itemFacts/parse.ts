export interface Named {
	id: number
	name: string
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const time = (value: unknown): number | null => {
	const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN
	return Number.isFinite(parsed) ? parsed : null
}

export const parseBundles = (json: unknown): Named[] => {
	const data = (json as { data?: unknown } | null)?.data

	return (Array.isArray(data) ? data : [])
		.filter((entry): entry is Named => isId(entry?.id) && typeof entry?.name === "string")
		.map(({ id, name }) => ({ id, name }))
}

/** A page of the friends who own an item; null when it isn't one. */
export const parseOwners = (json: unknown): { ids: number[]; total: number; cursor: string } | null => {
	const page = json as { connections?: unknown; totalCount?: unknown; cursor?: unknown } | null

	if (!page || !Array.isArray(page.connections)) {
		return null
	}

	const ids = page.connections.map((entry) => Number(entry?.id)).filter(isId)
	const total = Number(page.totalCount)

	return {
		ids,
		total: Number.isSafeInteger(total) && total > 0 ? total : ids.length,
		cursor: typeof page.cursor === "string" ? page.cursor : "",
	}
}

export interface PreviousPrice {
	price: number
	/** When a timed sale ended, if it was one. */
	endedAt: number | null
}

/** Roblox shows a limited's original price under its resale chart already. */
const RESOLD = new Set(["Limited", "LimitedUnique", "Collectible"])

/** Items only earned in experiences are listed at this. */
const PLACEHOLDER_PRICE = 1

export const previousPrice = (details: unknown, now = Date.now()): PreviousPrice | null => {
	const item = details as Record<string, unknown> | null

	if (!item || item["isOffSale"] !== true) {
		return null
	}

	const restrictions = Array.isArray(item["itemRestrictions"]) ? item["itemRestrictions"] : []
	const price = item["price"]

	if (
		restrictions.some((restriction) => RESOLD.has(restriction)) ||
		typeof price !== "number" ||
		!Number.isFinite(price) ||
		price < 0 ||
		price === PLACEHOLDER_PRICE
	) {
		return null
	}

	const ended = time(item["offSaleDeadline"])

	return { price, endedAt: ended !== null && ended <= now ? ended : null }
}

/** Avatar inventory item types: a bundle is listed as the outfit it puts on. */
export const ASSET_ITEM_TYPE = 1
export const OUTFIT_ITEM_TYPE = 2

/** The outfit a bundle's details list, which is how the avatar inventory knows the bundle. */
export const bundleOutfitId = (details: unknown): number | null => {
	const items = (details as { bundledItems?: unknown } | null)?.bundledItems
	const outfit = (Array.isArray(items) ? items : []).find((entry) => entry?.type === "UserOutfit")
	return isId(outfit?.id) ? outfit.id : null
}

export type InventorySort = "recentAdded" | "recentEquipped"

export const INVENTORY_SORTS: InventorySort[] = ["recentAdded", "recentEquipped"]

const TIME_FIELD: Record<InventorySort, string> = {
	recentAdded: "acquisitionTime",
	recentEquipped: "lastEquipTime",
}

/** Where each sort's time goes in an index entry: [acquired, equipped]. */
const SLOT: Record<InventorySort, 0 | 1> = { recentAdded: 0, recentEquipped: 1 }

/** How many of a sort's newest entries are kept, to know where the last scan began. */
const HEADS_KEPT = 20

export interface SortState {
	/** The newest entries the last scan saw, as key@time. */
	heads: string[]
	/** A full scan finished, so later ones only read what's new. */
	complete: boolean
	/** Where an unfinished full scan goes on from. */
	cursor: string | null
}

export interface InventoryIndex {
	times: Record<string, [number | null, number | null]>
	sorts: Record<InventorySort, SortState>
	checkedAt: number
}

export const emptyIndex = (): InventoryIndex => ({
	times: {},
	sorts: {
		recentAdded: { heads: [], complete: false, cursor: null },
		recentEquipped: { heads: [], complete: false, cursor: null },
	},
	checkedAt: 0,
})

export const inventoryKey = (itemType: number, itemId: number): string => `${itemType}:${itemId}`

interface PageEntry {
	key: string
	time: number
}

export const pageEntries = (json: unknown, sort: InventorySort): PageEntry[] => {
	const items = (json as { avatarInventoryItems?: unknown } | null)?.avatarInventoryItems
	const entries: PageEntry[] = []

	for (const item of Array.isArray(items) ? items : []) {
		const itemType = item?.itemCategory?.itemType
		const at = time(item?.[TIME_FIELD[sort]])

		if (isId(item?.itemId) && Number.isSafeInteger(itemType) && at !== null) {
			entries.push({ key: inventoryKey(itemType, item.itemId), time: at })
		}
	}

	return entries
}

export const signature = (entry: PageEntry): string => `${entry.key}@${entry.time}`

/** Adds a page's times; true when it reached an entry the last scan began with. */
export const mergePage = (
	index: InventoryIndex,
	sort: InventorySort,
	entries: PageEntry[],
	knownHeads: readonly string[],
): boolean => {
	const known = new Set(knownHeads)

	for (const entry of entries) {
		if (known.has(signature(entry))) {
			return true
		}

		const times = (index.times[entry.key] ??= [null, null])
		times[SLOT[sort]] = entry.time
	}

	return false
}

export const newHeads = (entries: PageEntry[], previous: readonly string[]): string[] =>
	[...new Set([...entries.map(signature), ...previous])].slice(0, HEADS_KEPT)

export const parseIndex = (stored: unknown): InventoryIndex | null => {
	const index = stored as InventoryIndex | null

	return index &&
		typeof index.times === "object" &&
		INVENTORY_SORTS.every((sort) => Array.isArray(index.sorts?.[sort]?.heads)) &&
		typeof index.checkedAt === "number"
		? index
		: null
}

export const ownedTimes = (
	index: InventoryIndex,
	key: string,
): { acquired: number | null; equipped: number | null } => {
	const [acquired, equipped] = index.times[key] ?? [null, null]
	return { acquired, equipped }
}
