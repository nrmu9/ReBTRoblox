import { defineSettings, json, toggle } from "@/platform/settings/declare"
import { BOOKMARK_LISTS } from "@/features/bookmarks/list"

export const bookmarkSettings = defineSettings("general", {
	bookmarks: toggle(true),
	// Bookmark lists, laid out in bookmarks/list.ts; not private, Home reads it early.
	bookmarkedGames: json(BOOKMARK_LISTS),
})
