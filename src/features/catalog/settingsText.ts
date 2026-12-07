import { defineSettingsText } from "@/platform/settings/text"
import { catalogSettings } from "@/features/catalog/settings"

export const catalogSettingsText = defineSettingsText(catalogSettings, {
	enabled: {
		label: "Marketplace features",
		desc: "Turns on ReBTRoblox's changes to the Marketplace",
		panel: { page: "catalog", master: true },
	},
	showOwnedAssets: {
		label: "Show Owned Items",
		desc: "Marks items you already own",
		panel: { page: "catalog", order: 10 },
	},
})
