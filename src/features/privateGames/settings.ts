import { defineSettings, toggle } from "@/platform/settings/declare"

export const privateGameSettings = defineSettings("gamedetails", {
	privateGames: toggle(true),
	// Off by default: the background notes which game a tab left for an error page.
	privateGamesRobust: toggle(false),
})

export const privatePassSettings = defineSettings("itemdetails", {
	privateGamePasses: toggle(true),
})
