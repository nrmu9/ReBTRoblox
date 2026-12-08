import { defineSettingsText } from "@/platform/settings/text"
import { hidingSettings } from "@/features/hiding/settings"

export const hidingSettingsText = defineSettingsText(hidingSettings, {
	hiding: {
		label: "Hide Games and Items",
		desc: "Hides the games, items and creators you pick from Home, Charts, search and the Marketplace. Also hides names that match your keywords",
		search: "block hidden hide creators keywords blacklist mute",
		panel: { page: "general", order: 25 },
	},
})
