import { choice, defineSettings, hidden, toggle } from "@/platform/settings/declare"
import { INVENTORY_TABS } from "@/features/site/defaultTabs"
import { ITEM_SORTS } from "@/features/inventory/sortOrder"

export const inventorySettings = defineSettings("inventory", {
	enabled: toggle({
		default: true,
		label: "Inventory features",
		desc: "Turns on ReBTRoblox's changes to inventory pages",
		panel: { page: "inventory", master: true },
	}),
	inventoryTools: toggle({
		default: true,
		label: "Inventory Tools",
		desc: "Adds Select to your own inventory, to remove several badges, decals, models or clothes at once",
		panel: { page: "inventory", order: 10 },
	}),
	defaultTab: choice({
		default: "none",
		options: INVENTORY_TABS,
		label: "Default Category",
		desc: "Which category inventories open on when the link doesn't pick one",
		panel: { page: "inventory", order: 20 },
	}),
	sortAndDates: toggle({
		default: true,
		label: "Inventory Sorting and Dates",
		desc: "Sorts inventories and favorites by date or name, and shows when each item was obtained",
		search: "sort order obtained favorites",
		panel: { page: "inventory", order: 30 },
	}),
	// The order last picked on each page.
	inventorySort: hidden({ default: "newest", validValues: ITEM_SORTS }),
	favoritesSort: hidden({ default: "newest", validValues: ITEM_SORTS }),
})
