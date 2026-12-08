import { defineSettingsText } from "@/platform/settings/text"
import { bookmarkSettings } from "@/features/bookmarks/settings"

export const bookmarkSettingsText = defineSettingsText(bookmarkSettings, {
	bookmarks: {
		label: "Bookmarks",
		desc: "Bookmark games into lists from their page or their hover buttons. Each list is a row on Home. You can move the rows under Home rows",
		panel: { page: "general", section: "gameTiles", order: 30 },
	},
})
