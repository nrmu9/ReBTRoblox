import { defineSettingsText } from "@/platform/settings/text"
import { quickPlaySettings } from "@/features/quickPlay/settings"

export const quickPlaySettingsText = defineSettingsText(quickPlaySettings, {
	quickPlay: {
		label: "Quick Play",
		desc: "Hover a game anywhere on the site for buttons to play, bookmark or hide it. Paid games show their price instead",
		panel: { page: "general", section: "gameTiles", order: 10 },
	},
})
