import { defineSettings, toggle } from "@/platform/settings/declare"

export const profileHiddenGameSettings = defineSettings("profile", {
	hiddenGames: toggle({
		default: true,
		label: "Hidden Experiences",
		desc: "Shows the experiences someone made that aren't public, when their inventory is visible",
		requires: "none",
		panel: { page: "profile", order: 140 },
	}),
})

export const groupHiddenGameSettings = defineSettings("groups", {
	hiddenGames: toggle({
		default: true,
		label: "Hidden Experiences",
		desc: "Shows a community's experiences that aren't public",
		panel: { page: "groups", order: 30 },
	}),
})
