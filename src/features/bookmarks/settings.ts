import { defineSettings, json, toggle } from "@/platform/settings/declare"
import { BOOKMARK_LISTS } from "@/features/bookmarks/list"

export const bookmarkSettings = defineSettings("general", {
	bookmarks: toggle(true),
	// Laid out in bookmarks/list.ts. Not private because Home reads it early.
	bookmarkedGames: json(BOOKMARK_LISTS),
})
