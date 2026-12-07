import { choice, defineSettings, hidden, toggle } from "@/platform/settings/declare"
import { INVENTORY_TABS } from "@/features/site/defaultTabs"
import { ITEM_SORTS } from "@/features/inventory/sortOrder"

export const inventorySettings = defineSettings("inventory", {
	enabled: toggle(true),
	inventoryTools: toggle(true),
	defaultTab: choice(
		INVENTORY_TABS.map(([value]) => value),
		"none",
	),
	sortAndDates: toggle(true),
	// The order last picked on each page.
	inventorySort: hidden({ default: "newest", validValues: ITEM_SORTS }),
	favoritesSort: hidden({ default: "newest", validValues: ITEM_SORTS }),
})
