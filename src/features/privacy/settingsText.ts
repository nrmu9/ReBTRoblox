import { defineSettingsText } from "@/platform/settings/text"
import { privacySettings } from "@/features/privacy/settings"

export const privacySettingsText = defineSettingsText(privacySettings, {
	privacyToggles: {
		label: "Privacy Menu",
		desc: "Adds a shield to the top bar to change who can see you online, join you, invite you to private servers and see your inventory. It only changes a setting when you pick a new value",
		panel: { page: "general", order: 190 },
	},
})
