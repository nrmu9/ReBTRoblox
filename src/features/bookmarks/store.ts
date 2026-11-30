import { SETTINGS } from "@/platform/settings"
import { parseBookmarks, serializeBookmarks, toggleBookmark, type Bookmark } from "@/features/bookmarks/list"

const PATH = "general.bookmarkedGames"

export const getBookmarks = (): Bookmark[] => parseBookmarks(SETTINGS.get(PATH))

export const isBookmarked = (universeId: number): boolean =>
	getBookmarks().some((game) => game.universeId === universeId)

export const flipBookmark = (game: Bookmark): boolean => {
	const list = toggleBookmark(getBookmarks(), game)
	SETTINGS.set(PATH, serializeBookmarks(list))
	return list.some((entry) => entry.universeId === game.universeId)
}

/** Also fires for changes made in other tabs. */
export const onBookmarksChange = (fn: () => void): (() => void) => SETTINGS.onChange(PATH, fn)
