import { SETTINGS } from "@/platform/settings"
import {
	createList,
	deleteList,
	listsHolding,
	parseBookmarkLists,
	serializeBookmarkLists,
	setBookmarked,
	toggleBookmark,
	type Bookmark,
	type BookmarkList,
} from "@/features/bookmarks/list"
import { rowKeyOf } from "@/features/bookmarks/rowKeys"

const PATH = "general.bookmarkedGames"

export const getBookmarkLists = (): BookmarkList[] => parseBookmarkLists(SETTINGS.get(PATH))

export const saveBookmarkLists = (lists: readonly BookmarkList[]): void => {
	SETTINGS.set(PATH, serializeBookmarkLists(lists))
}

export const isBookmarked = (universeId: number): boolean =>
	listsHolding(getBookmarkLists(), universeId).length > 0

/** Into the first list, or out of it. */
export const flipBookmark = (game: Bookmark): void =>
	saveBookmarkLists(toggleBookmark(getBookmarkLists(), game))

export const setBookmarkedIn = (listId: number, game: Bookmark, saved: boolean): void =>
	saveBookmarkLists(setBookmarked(getBookmarkLists(), listId, game, saved))

/** The new list's id, or null when there can be no more. */
export const addBookmarkList = (name: string, game?: Bookmark): number | null => {
	const made = createList(getBookmarkLists(), name)

	if (!made) {
		return null
	}

	saveBookmarkLists(game ? setBookmarked(made.lists, made.id, game, true) : made.lists)
	return made.id
}

const withoutKey = (path: "home.hiddenRows" | "home.rowOrder", key: string) => {
	let keys: unknown = []

	try {
		keys = JSON.parse(SETTINGS.get(path) || "[]")
	} catch {}

	if (Array.isArray(keys) && keys.map(String).includes(key)) {
		const kept = keys.map(String).filter((entry) => entry !== key)
		SETTINGS.set(path, kept.length ? JSON.stringify(kept) : "")
	}
}

/** Its Home row's hidden state and place go too, so a later list given the same id starts fresh. */
export const removeBookmarkList = (listId: number): void => {
	saveBookmarkLists(deleteList(getBookmarkLists(), listId))
	withoutKey("home.hiddenRows", rowKeyOf(listId))
	withoutKey("home.rowOrder", rowKeyOf(listId))
}

/** Also fires for changes made in other tabs. */
export const onBookmarksChange = (fn: () => void): (() => void) => SETTINGS.onChange(PATH, fn)
