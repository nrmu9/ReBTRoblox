import { defineSettings, toggle } from "@/platform/settings/declare"

export const groupSettings = defineSettings("groups", {
	enabled: toggle(true),
	modifyLayout: toggle(true),
	exactCounts: toggle(true),
	communityStats: toggle(true),
	pendingTab: toggle(true),
	bulkLeave: toggle(true),
})
