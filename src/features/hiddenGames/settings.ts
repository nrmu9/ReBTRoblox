import { defineSettings, toggle } from "@/platform/settings/declare"

export const profileHiddenGameSettings = defineSettings("profile", {
	hiddenGames: toggle(true),
})

export const groupHiddenGameSettings = defineSettings("groups", {
	hiddenGames: toggle(true),
})
