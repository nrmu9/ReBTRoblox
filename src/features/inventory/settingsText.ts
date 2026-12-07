import { defineSettingsText, optionLabels } from "@/platform/settings/text"
import { inventorySettings } from "@/features/inventory/settings"
import { INVENTORY_TABS } from "@/features/site/defaultTabs"

export const inventorySettingsText = defineSettingsText(inventorySettings, {
	enabled: {
		label: "Inventory features",
		desc: "Turns on ReBTRoblox's changes to inventory pages",
		panel: { page: "inventory", master: true },
	},
	inventoryTools: {
		label: "Inventory Tools",
		desc: "Adds Select to your own inventory, to remove several badges, decals, models or clothes at once",
		panel: { page: "inventory", order: 10 },
	},
	defaultTab: {
		options: optionLabels(INVENTORY_TABS),
		label: "Default Category",
		desc: "Which category inventories open on when the link doesn't pick one",
		panel: { page: "inventory", order: 20 },
	},
	sortAndDates: {
		label: "Inventory Sorting and Dates",
		desc: "Sorts inventories and favorites by date or name, and shows when each item was obtained",
		search: "sort order obtained favorites",
		panel: { page: "inventory", order: 30 },
	},
})
