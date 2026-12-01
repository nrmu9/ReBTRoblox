import { defineSettings, toggle } from "@/platform/settings/declare"

export const privateGameSettings = defineSettings("gamedetails", {
	privateGames: toggle({
		default: true,
		label: "View Private and Moderated Games",
		desc: "Shows the page of a game Roblox won't show you as it would normally look, with its passes and badges",
		requires: "none",
		panel: { page: "gamedetails", order: 290 },
	}),
	// Off by default: the background notes which game a tab left for an error page.
	privateGamesRobust: toggle({
		default: false,
		label: "Robust Private Game Detection",
		desc: "Also finds them when Roblox sends a game link to its error page, by noting which game each tab was opening",
		requires: "gamedetails.privateGames",
		panel: { page: "gamedetails", order: 300 },
	}),
})

export const privatePassSettings = defineSettings("itemdetails", {
	privateGamePasses: toggle({
		default: true,
		label: "View Passes of Private Games",
		desc: "Shows the page of a pass whose game is private or moderated, where Roblox shows an error",
		requires: "none",
		panel: { page: "itemdetails", order: 40 },
	}),
})
