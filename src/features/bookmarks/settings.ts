import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const bookmarkSettings = defineSettings("general", {
	bookmarks: toggle({
		default: true,
		label: "Bookmarks",
		desc: "Bookmark games from their page or a game's hover buttons. They show in a Bookmarks row on Home, which you can move under Home rows",
		panel: { page: "general", section: "gameTiles", order: 30 },
	}),
	// JSON list of [universeId, rootPlaceId, name], newest first; not private, Home reads it early.
	bookmarkedGames: hidden({ default: "" }),
})
