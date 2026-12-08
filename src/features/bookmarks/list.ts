// Stored in settings so they sync, as one flat JSON list. [name, id] starts a bookmark list and
// [universeId, rootPlaceId, name] is a game in it, newest first. Games before any [name, id] belong to
// the first list. The single list older builds saved reads as is, and those builds still see every game.

import { isId } from "@/api/check"
import { decodeJson, encodeJson, type JsonCodec } from "@/platform/settings/json"
import { isListId, MOST_LIST_ID } from "@/features/bookmarks/rowKeys"

export interface Bookmark {
	universeId: number
	rootPlaceId: number
	name: string
}

export interface BookmarkList {
	/** Stable through renames and moves. The Home row's key comes from it. */
	id: number
	name: string
	games: Bookmark[]
}

/** In all lists together. A game takes about 55 characters, so a full set is near 16 KB of sync's 90 KB. */
export const MOST_BOOKMARKS = 300

/** Each list is a Home row, and more rows than this stop being useful. */
export const MOST_LISTS = 20

export const LIST_NAME_LENGTH = 40

const GAME_NAME_LENGTH = 80

export const DEFAULT_LIST_ID = 1

export const DEFAULT_LIST_NAME = "Bookmarks"

export const defaultList = (): BookmarkList => ({ id: DEFAULT_LIST_ID, name: DEFAULT_LIST_NAME, games: [] })

export const cleanListName = (name: string): string =>
	name.replace(/\s+/g, " ").trim().slice(0, LIST_NAME_LENGTH).trim()

/** Always at least one list. One-click bookmarks go in the first. */
export const readBookmarkLists = (entries: unknown): BookmarkList[] => {
	const lists: BookmarkList[] = []
	// Null before the first header. False after an unreadable header, whose games are dropped.
	let current: BookmarkList | null | false = null
	let total = 0

	const listFor = (id: number, name: string): BookmarkList | false => {
		const known = lists.find((list) => list.id === id)

		if (known || lists.length >= MOST_LISTS) {
			return known ?? false
		}

		const made = { id, name: cleanListName(name) || DEFAULT_LIST_NAME, games: [] }
		lists.push(made)
		return made
	}

	for (const entry of Array.isArray(entries) ? entries : []) {
		if (!Array.isArray(entry)) {
			continue
		}

		const [first, second, name] = entry as unknown[]

		if (typeof first === "string") {
			current = isListId(second) ? listFor(second, first) : false
			continue
		}

		if (!isId(first) || !isId(second)) {
			continue
		}

		current ??= listFor(DEFAULT_LIST_ID, DEFAULT_LIST_NAME)

		if (current && total < MOST_BOOKMARKS && !current.games.some((game) => game.universeId === first)) {
			current.games.push({
				universeId: first,
				rootPlaceId: second,
				name: typeof name === "string" ? name.slice(0, GAME_NAME_LENGTH) : "",
			})
			total++
		}
	}

	return lists.length ? lists : [defaultList()]
}

const isPlainDefault = (list: BookmarkList | undefined) =>
	list?.id === DEFAULT_LIST_ID && list.name === DEFAULT_LIST_NAME

/** A lone Bookmarks list is stored just as older builds stored it. */
export const bookmarkEntries = (lists: readonly BookmarkList[]): unknown[] => {
	const entries: unknown[] = []

	lists.forEach((list, index) => {
		if (index > 0 || !isPlainDefault(list) || !list.games.length) {
			entries.push([list.name, list.id])
		}

		for (const game of list.games) {
			entries.push([game.universeId, game.rootPlaceId, game.name.slice(0, GAME_NAME_LENGTH)])
		}
	})

	return entries
}

/** How general.bookmarkedGames is stored. The empty default is stored as nothing. */
export const BOOKMARK_LISTS: JsonCodec<readonly BookmarkList[]> = {
	default: [defaultList()],
	read: readBookmarkLists,
	write: bookmarkEntries,
}

export const parseBookmarkLists = (text: string | undefined): readonly BookmarkList[] =>
	decodeJson(BOOKMARK_LISTS, text)

export const serializeBookmarkLists = (lists: readonly BookmarkList[]): string =>
	encodeJson(BOOKMARK_LISTS, lists)

export const totalBookmarks = (lists: readonly BookmarkList[]): number =>
	lists.reduce((sum, list) => sum + list.games.length, 0)

export const listsHolding = (lists: readonly BookmarkList[], universeId: number): BookmarkList[] =>
	lists.filter((list) => list.games.some((game) => game.universeId === universeId))

/** False when every slot is taken and the list has no game of its own to make room with. */
export const canAddTo = (lists: readonly BookmarkList[], listId: number): boolean =>
	totalBookmarks(lists) < MOST_BOOKMARKS || !!lists.find((list) => list.id === listId)?.games.length

/** Adds to the front or takes it out. When all slots are full, that list's oldest game makes room. */
export const setBookmarked = (
	lists: readonly BookmarkList[],
	listId: number,
	game: Bookmark,
	saved: boolean,
): BookmarkList[] => {
	const full = totalBookmarks(lists) >= MOST_BOOKMARKS

	return lists.map((list) => {
		const holds = list.games.some((entry) => entry.universeId === game.universeId)

		if (list.id !== listId || holds === saved) {
			return list
		}

		if (!saved) {
			return { ...list, games: list.games.filter((entry) => entry.universeId !== game.universeId) }
		}

		if (full && !list.games.length) {
			return list
		}

		return { ...list, games: [game, ...(full ? list.games.slice(0, -1) : list.games)] }
	})
}

/** Toggles the game in the first list. */
export const toggleBookmark = (lists: readonly BookmarkList[], game: Bookmark): BookmarkList[] => {
	const first = lists[0] ?? defaultList()
	const saved = first.games.some((entry) => entry.universeId === game.universeId)
	return setBookmarked(lists.length ? lists : [first], first.id, game, !saved)
}

/** The next id past the highest, so a deleted list's id is rarely taken again. */
const nextListId = (lists: readonly BookmarkList[]): number | null => {
	const used = new Set(lists.map((list) => list.id))
	const next = Math.max(0, ...used) + 1

	if (next <= MOST_LIST_ID) {
		return next
	}

	for (let id = 1; id <= MOST_LIST_ID; id++) {
		if (!used.has(id)) {
			return id
		}
	}

	return null
}

/** Null when there are as many lists as there can be, or the name is blank. */
export const createList = (
	lists: readonly BookmarkList[],
	name: string,
): { lists: BookmarkList[]; id: number } | null => {
	const clean = cleanListName(name)
	const id = nextListId(lists)

	if (!clean || id === null || lists.length >= MOST_LISTS) {
		return null
	}

	return { lists: [...lists, { id, name: clean, games: [] }], id }
}

export const renameList = (lists: readonly BookmarkList[], listId: number, name: string): BookmarkList[] => {
	const clean = cleanListName(name)
	return clean ? lists.map((list) => (list.id === listId ? { ...list, name: clean } : list)) : [...lists]
}

/** Deleting the last list leaves an empty Bookmarks list, as a new install has. */
export const deleteList = (lists: readonly BookmarkList[], listId: number): BookmarkList[] => {
	const kept = lists.filter((list) => list.id !== listId)
	return kept.length ? kept : [defaultList()]
}

/** Lists left out of `ids` keep their order after the ones in it. */
export const orderLists = (lists: readonly BookmarkList[], ids: readonly number[]): BookmarkList[] => {
	const rank = new Map(ids.map((id, index) => [id, index]))
	return lists.toSorted((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
}

/** Out of one list and to the front of another. A game the other list already has only leaves the first. */
export const moveBookmark = (
	lists: readonly BookmarkList[],
	fromId: number,
	toId: number,
	universeId: number,
): BookmarkList[] => {
	const game = lists
		.find((list) => list.id === fromId)
		?.games.find((entry) => entry.universeId === universeId)

	if (!game || fromId === toId || !lists.some((list) => list.id === toId)) {
		return [...lists]
	}

	return setBookmarked(setBookmarked(lists, fromId, game, false), toId, game, true)
}

/** The title and what a click on the bookmark does. Pick asks which lists. */
export const bookmarkAction = (
	listNames: readonly string[],
	savedIn: readonly string[],
): { action: "add" | "remove" | "pick"; title: string } => {
	if (!savedIn.length) {
		return { action: "add", title: `Add to your ${listNames[0] ?? "Bookmarks"} row on Home` }
	}

	if (listNames.length === 1) {
		return { action: "remove", title: `Remove from your ${listNames[0]} row on Home` }
	}

	return { action: "pick", title: `In ${savedIn.join(", ")}. Click to change lists` }
}
