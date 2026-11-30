import { defineSettings, toggle } from "@/platform/settings/declare"

export const itemDetailSettings = defineSettings("itemdetails", {
	enabled: toggle({
		default: true,
		label: "Item page features",
		desc: "Turns on ReBTRoblox's changes to item pages",
		panel: { page: "itemdetails", master: true },
	}),
	showSales: toggle({
		default: true,
		label: "Show Sales",
		desc: "Shows how many times an item has sold",
		panel: { page: "itemdetails", order: 10 },
	}),
	showCreatedAndUpdated: toggle({
		default: true,
		label: "Show Created and Updated",
		desc: "Shows when an item was created and last updated",
		panel: { page: "itemdetails", order: 20 },
	}),
	exactCounts: toggle({
		default: true,
		label: "Exact Favorite Count",
		desc: "Shows the exact number of favorites",
		panel: { page: "itemdetails", order: 30 },
	}),
})
