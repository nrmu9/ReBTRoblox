import { SETTINGS } from "@/platform/settings"
import {
	createList,
	deleteList,
	listsHolding,
	setBookmarked,
	toggleBookmark,
	type Bookmark,
	type BookmarkList,
} from "@/features/bookmarks/list"
import { rowKeyOf } from "@/features/bookmarks/rowKeys"

const PATH = "general.bookmarkedGames"

export const getBookmarkLists = (): readonly BookmarkList[] => SETTINGS.get(PATH)

export const saveBookmarkLists = (lists: readonly BookmarkList[]): void => {
	SETTINGS.set(PATH, lists)
}

export const isBookmarked = (universeId: number): boolean =>
	listsHolding(getBookmarkLists(), universeId).length > 0

/** Toggles the game in the first list. */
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
	const keys = SETTINGS.get(path)

	if (keys.includes(key)) {
		SETTINGS.set(
			path,
			keys.filter((entry) => entry !== key),
		)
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
