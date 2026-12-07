import { defineSettings, toggle } from "@/platform/settings/declare"

export const transactionSettings = defineSettings("transactions", {
	totalSpent: toggle(true),
	spendingBreakdown: toggle(true),
	insights: toggle(true),
	totalEarned: toggle(true),
	revenueBreakdown: toggle(true),
	pendingSoon: toggle(true),
})

export const gameSpendingSettings = defineSettings("gamedetails", {
	totalSpent: toggle(true),
})
