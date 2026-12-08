import { defineSettingsText } from "@/platform/settings/text"
import { profileHiddenGameSettings, groupHiddenGameSettings } from "@/features/hiddenGames/settings"

export const profileHiddenGameSettingsText = defineSettingsText(profileHiddenGameSettings, {
	hiddenGames: {
		label: "Hidden Experiences",
		desc: "Shows experiences someone made that aren't public. Needs their inventory to be visible",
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
