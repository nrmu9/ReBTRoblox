import { defineSettingsText } from "@/platform/settings/text"
import { itemDetailSettings } from "@/features/itemDetails/settings"

export const itemDetailSettingsText = defineSettingsText(itemDetailSettings, {
	enabled: {
		label: "Item page features",
		desc: "Turns on ReBTRoblox's changes to item pages",
		panel: { page: "itemdetails", master: true },
	},
	showSales: {
		label: "Show Sales",
		desc: "Shows how many times an item has sold",
		panel: { page: "itemdetails", order: 10 },
	},
	showCreatedAndUpdated: {
		label: "Show Created and Updated",
		desc: "Shows when an item was created and last updated",
		panel: { page: "itemdetails", order: 20 },
	},
	badgeStats: {
		label: "Badge Rarity",
		desc: "Shows how many won a badge yesterday and how rare it is on the badge's page",
		panel: { page: "itemdetails", order: 25 },
	},
	exactCounts: {
		label: "Exact Favorite Count",
		desc: "Shows the exact number of favorites",
		panel: { page: "itemdetails", order: 30 },
	},
})
