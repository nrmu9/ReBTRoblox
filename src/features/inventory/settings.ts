import { choice, defineSettings, toggle } from "@/platform/settings/declare"
import { INVENTORY_TABS } from "@/features/site/defaultTabs"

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
})
