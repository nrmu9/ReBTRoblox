import { defineSettingsText } from "@/platform/settings/text"
import { bannedProfileSettings, hiddenItemSettings } from "@/features/hiddenPages/settings"

export const bannedProfileSettingsText = defineSettingsText(bannedProfileSettings, {
	bannedProfiles: {
		label: "View Banned Profiles",
		desc: "Shows what's still public about a banned account, where Roblox shows an error",
		requires: "none",
		panel: { page: "profile", order: 190 },
	},
})

export const hiddenItemSettingsText = defineSettingsText(hiddenItemSettings, {
	hiddenItems: {
		label: "View Hidden Items",
		desc: "Shows the page of a moderated or hidden item or bundle, where Roblox sends you back to the Marketplace",
		requires: "none",
		panel: { page: "itemdetails", order: 130 },
	},
})
