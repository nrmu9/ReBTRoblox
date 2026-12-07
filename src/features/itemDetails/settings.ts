import { defineSettings, toggle } from "@/platform/settings/declare"

export const itemDetailSettings = defineSettings("itemdetails", {
	enabled: toggle(true),
	showSales: toggle(true),
	showCreatedAndUpdated: toggle(true),
	badgeStats: toggle(true),
	exactCounts: toggle(true),
})
