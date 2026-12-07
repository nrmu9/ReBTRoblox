import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const bookmarkSettings = defineSettings("general", {
	bookmarks: toggle(true),
	// Bookmark lists, laid out in bookmarks/list.ts; not private, Home reads it early.
	bookmarkedGames: hidden({ default: "" }),
})
