import { defineSettingsText } from "@/platform/settings/text"
import { profileHiddenGameSettings, groupHiddenGameSettings } from "@/features/hiddenGames/settings"

export const profileHiddenGameSettingsText = defineSettingsText(profileHiddenGameSettings, {
	hiddenGames: {
		label: "Hidden Experiences",
		desc: "Shows the experiences someone made that aren't public, when their inventory is visible",
		requires: "none",
		panel: { page: "profile", order: 140 },
	},
})

export const groupHiddenGameSettingsText = defineSettingsText(groupHiddenGameSettings, {
	hiddenGames: {
		label: "Hidden Experiences",
		desc: "Shows a community's experiences that aren't public",
		panel: { page: "groups", order: 30 },
	},
})
