import { STORAGE } from "@/core/env"
import { delay, getJson } from "@/core/util"
import {
	INVENTORY_SORTS,
	type InventoryIndex,
	type InventorySort,
	emptyIndex,
	mergePage,
	newHeads,
	pageEntries,
	parseIndex,
} from "@/feat/itemFacts/parse"

// Only the avatar inventory knows when items were added and worn; kept per user, later looks read only what is new.

const STORAGE_KEY = (userId: number) => `avatarInventoryTimes.${userId}`

/** Within this, another visit uses what's stored without asking again. */
const FRESH_FOR = 60e3
const PAGE_SIZE = 120
const PAGE_DELAY = 150
/** A quick look past this many new pages means a full scan is cheaper to trust. */
const MAX_NEW_PAGES = 5
const SAVE_EVERY_PAGES = 5

const load = (userId: number): Promise<InventoryIndex> =>
	new Promise((resolve) =>
		STORAGE.get(STORAGE_KEY(userId), (data) =>
			resolve(parseIndex(data?.[STORAGE_KEY(userId)]) ?? emptyIndex()),
		),
	)

const save = (userId: number, index: InventoryIndex): Promise<void> =>
	new Promise((resolve) => STORAGE.set({ [STORAGE_KEY(userId)]: index }, () => resolve()))

const fetchPage = (sort: InventorySort, cursor: string | null) =>
	getJson<{ avatarInventoryItems?: unknown; nextPageToken?: unknown }>(
		`https://avatar.roblox.com/v1/avatar-inventory?sortOption=${sort}&pageLimit=${PAGE_SIZE}${
			cursor ? `&pageToken=${encodeURIComponent(cursor)}` : ""
		}`,
	)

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
		const json = await fetchPage(sort, cursor)

		if (!json) {
			// A saved cursor can expire, so an unfinished scan starts over next time.
			state.cursor = null
			return
		}

		const entries = pageEntries(json, sort)

		// A full scan's start is where the next quick look stops, even if it's resumed later.
		if (!cursor && quick) {
			heads = newHeads(entries, state.heads)
		} else if (!cursor) {
			state.heads = newHeads(entries, [])
		}

		const reachedKnown = mergePage(index, sort, entries, quick ? state.heads : [])
		cursor = typeof json.nextPageToken === "string" && json.nextPageToken ? json.nextPageToken : null
		pages++

		if (!quick) {
			state.cursor = cursor
			state.complete = !cursor
		}

		const finished = !cursor || reachedKnown

		// Only once every new entry is in, or a failed page would leave a gap the next look skips.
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

// One tab scans at a time; the others then find it fresh.
const withLock = <T>(name: string, task: () => Promise<T>): Promise<T> => {
	try {
		return navigator.locks.request(name, task)
	} catch {
		return task()
	}
}

/** Calls back whenever more is known, the last time when it's up to date. */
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
