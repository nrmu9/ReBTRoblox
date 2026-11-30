import { defineSettings, toggle } from "@/platform/settings/declare"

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
})
