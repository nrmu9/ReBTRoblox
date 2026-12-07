import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const bookmarkSettings = defineSettings("general", {
	bookmarks: toggle({
		default: true,
		label: "Bookmarks",
		desc: "Bookmark games from their page or a game's hover buttons into lists. Each list shows as a row on Home, which you can move under Home rows",
		panel: { page: "general", section: "gameTiles", order: 30 },
	}),
	// Bookmark lists, laid out in bookmarks/list.ts; not private, Home reads it early.
	bookmarkedGames: hidden({ default: "" }),
})
