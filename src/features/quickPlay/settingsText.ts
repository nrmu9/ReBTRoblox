import { defineSettingsText } from "@/platform/settings/text"
import { quickPlaySettings } from "@/features/quickPlay/settings"

export const quickPlaySettingsText = defineSettingsText(quickPlaySettings, {
	quickPlay: {
		label: "Quick Play",
		desc: "Hover a game anywhere on the site to play it right away. Paid games show their price instead",
		panel: { page: "general", section: "gameTiles", order: 10 },
	},
	quickPlayServers: {
		label: "Private Servers in Quick Play",
		desc: "Adds a menu next to Play with the private servers you can join",
		requires: "general.quickPlay",
		panel: { page: "general", section: "gameTiles", order: 20 },
	},
})
