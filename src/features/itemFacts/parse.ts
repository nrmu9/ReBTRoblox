import type { InventoryEntry } from "@/api/endpoints/avatar"
import type { CatalogItem } from "@/api/endpoints/catalog"
import type { FriendOwners } from "@/api/endpoints/profiles"
import type { UserId } from "@/api/ids"

export interface Named {
	id: number
	name: string
}

const time = (value: unknown): number | null => {
	const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN
	return Number.isFinite(parsed) ? parsed : null
}

/** A page of the friends who own an item, or null when the answer isn't one. */
export const parseOwners = (
	page: FriendOwners | null,
): { ids: UserId[]; total: number; cursor: string } | null => {
	if (!page) {
		return null
	}

	const ids = page.connections.map((entry) => entry.id)

	return { ids, total: page.totalCount || ids.length, cursor: page.cursor }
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

export const previousPrice = (item: CatalogItem | null, now = Date.now()): PreviousPrice | null => {
	const price = item?.price ?? null

	if (
		!item?.isOffSale ||
		item.itemRestrictions.some((restriction) => RESOLD.has(restriction)) ||
		price === null ||
		price < 0 ||
		price === PLACEHOLDER_PRICE
	) {
		return null
	}

	const ended = time(item.offSaleDeadline)

	return { price, endedAt: ended !== null && ended <= now ? ended : null }
}

/** The outfit a bundle's details list, which is how the avatar inventory knows the bundle. */
export const bundleOutfitId = (details: CatalogItem): number | null =>
	details.bundledItems.find((entry) => entry.type === "UserOutfit")?.id ?? null

export type InventorySort = "recentAdded" | "recentEquipped"

export const INVENTORY_SORTS: InventorySort[] = ["recentAdded", "recentEquipped"]

const TIME_FIELD = {
	recentAdded: "acquisitionTime",
	recentEquipped: "lastEquipTime",
} as const satisfies Record<InventorySort, keyof InventoryEntry>

/** Where each sort's time goes in an index entry: [acquired, equipped]. */
const SLOT: Record<InventorySort, 0 | 1> = { recentAdded: 0, recentEquipped: 1 }

/** A sort's newest entries are kept to know where the last scan began. */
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

export const pageEntries = (items: readonly InventoryEntry[], sort: InventorySort): PageEntry[] => {
	const entries: PageEntry[] = []

	for (const item of items) {
		const at = item[TIME_FIELD[sort]]

		if (at !== null) {
			entries.push({ key: inventoryKey(item.itemCategory.itemType, item.itemId), time: at })
		}
	}

	return entries
}

export const signature = (entry: PageEntry): string => `${entry.key}@${entry.time}`

/** Adds a page's times. Returns true when it reaches an entry the last scan began with. */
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

export const ownedTimes = (
	index: InventoryIndex,
	key: string,
): { acquired: number | null; equipped: number | null } => {
	const [acquired, equipped] = index.times[key] ?? [null, null]
	return { acquired, equipped }
}
