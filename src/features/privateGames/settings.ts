import { defineSettings, toggle } from "@/platform/settings/declare"

export const privateGameSettings = defineSettings("gamedetails", {
	privateGames: toggle(true),
	// Off by default because the background then notes which game each tab left for an error page.
	privateGamesRobust: toggle(false),
})

export const privatePassSettings = defineSettings("itemdetails", {
	privateGamePasses: toggle(true),
})
