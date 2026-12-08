import { defineSettingsText } from "@/platform/settings/text"
import { privateGameSettings, privatePassSettings } from "@/features/privateGames/settings"

export const privateGameSettingsText = defineSettingsText(privateGameSettings, {
	privateGames: {
		label: "View Private and Moderated Games",
		desc: "Shows a game Roblox won't show you on a normal game page, with its passes and badges",
		requires: "none",
		panel: { page: "gamedetails", order: 290 },
	},
	privateGamesRobust: {
		label: "Robust Private Game Detection",
		desc: "Also finds them when Roblox sends a game link to its error page. It notes which game each tab was opening",
		requires: "gamedetails.privateGames",
		panel: { page: "gamedetails", order: 300 },
	},
})

export const privatePassSettingsText = defineSettingsText(privatePassSettings, {
	privateGamePasses: {
		label: "View Passes of Private Games",
		desc: "Shows a pass page in place of Roblox's error when the pass's game is private or moderated",
		requires: "none",
		panel: { page: "itemdetails", order: 40 },
	},
})
