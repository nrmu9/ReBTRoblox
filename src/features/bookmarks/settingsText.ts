import { defineSettingsText } from "@/platform/settings/text"
import { bookmarkSettings } from "@/features/bookmarks/settings"

export const bookmarkSettingsText = defineSettingsText(bookmarkSettings, {
	bookmarks: {
		label: "Bookmarks",
		desc: "Bookmark games from their page or a game's hover buttons into lists. Each list shows as a row on Home, which you can move under Home rows",
		panel: { page: "general", section: "gameTiles", order: 30 },
	},
})
