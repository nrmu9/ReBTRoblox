import { storage } from "@/platform/extensionStorage"
import { api, orNull } from "@/api"
import { delay } from "@/util"
import {
	INVENTORY_SORTS,
	type InventoryIndex,
	type InventorySort,
	emptyIndex,
	mergePage,
	newHeads,
	pageEntries,
	parseIndex,
} from "@/features/itemFacts/parse"
import { MINUTE } from "@/util/time"

// Only the avatar inventory knows when items were added and worn. It is stored per user and later visits read only what's new.

const STORAGE_KEY = (userId: number) => `avatarInventoryTimes.${userId}` as const

/** A visit within this long uses the stored copy without asking again. */
const FRESH_FOR = MINUTE
const PAGE_SIZE = 120
const PAGE_DELAY = 150
/** Past this many new pages, a quick look turns into a full scan. */
const MAX_NEW_PAGES = 5
const SAVE_EVERY_PAGES = 5

const load = async (userId: number): Promise<InventoryIndex> =>
	parseIndex((await storage.get(STORAGE_KEY(userId)))[STORAGE_KEY(userId)]) ?? emptyIndex()

const save = (userId: number, index: InventoryIndex): Promise<void> => storage.set(STORAGE_KEY(userId), index)

const fetchPage = (sort: InventorySort, cursor: string | null) =>
	orNull(api.avatar.inventory({ sort, pageLimit: PAGE_SIZE, cursor: cursor ?? "" }))

const scanSort = async (
	userId: number,
	index: InventoryIndex,
	sort: InventorySort,
	onPage: () => void,
): Promise<void> => {
	const state = index.sorts[sort]
	let quick = state.complete
	let cursor = quick ? null : state.cursor
	let heads: string[] | null = null
	let pages = 0

	while (true) {
		const page = await fetchPage(sort, cursor)

		if (!page) {
			// A saved cursor can expire, so an unfinished scan starts over next time.
			state.cursor = null
			return
		}

		const entries = pageEntries(page.items, sort)

		// A full scan's start is where the next quick look stops, even if it's resumed later.
		if (!cursor && quick) {
			heads = newHeads(entries, state.heads)
		} else if (!cursor) {
			state.heads = newHeads(entries, [])
		}

		const reachedKnown = mergePage(index, sort, entries, quick ? state.heads : [])
		cursor = page.next || null
		pages++

		if (!quick) {
			state.cursor = cursor
			state.complete = !cursor
		}

		const finished = !cursor || reachedKnown

		// Heads move only once every new entry is in. Otherwise a failed page would leave a gap the next look skips.
		if (finished && heads) {
			state.heads = heads
		}

		onPage()

		if (finished) {
			return
		}

		if (pages % SAVE_EVERY_PAGES === 0) {
			await save(userId, index)
		}

		if (quick && pages >= MAX_NEW_PAGES) {
			quick = false
			state.complete = false
		}

		await delay(PAGE_DELAY)
	}
}

// One tab scans at a time. The others then find the index fresh.
const withLock = <T>(name: string, task: () => Promise<T>): Promise<T> => {
	try {
		return navigator.locks.request(name, task)
	} catch {
		return task()
	}
}

/** Calls onUpdate whenever more is known. The last call has the up-to-date index. */
export const refreshInventoryTimes = (userId: number, onUpdate: (index: InventoryIndex) => void) =>
	withLock(`btr-avatar-inventory-${userId}`, async () => {
		const index = await load(userId)
		onUpdate(index)

		if (Date.now() - index.checkedAt < FRESH_FOR) {
			return
		}

		for (const sort of INVENTORY_SORTS) {
			await scanSort(userId, index, sort, () => onUpdate(index))
		}

		index.checkedAt = Date.now()
		await save(userId, index)
		onUpdate(index)
	})
