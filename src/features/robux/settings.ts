import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const robuxSettings = defineSettings("general", {
	higherRobuxPrecision: toggle(true),
	cacheRobuxAmount: toggle(true),
	robuxAutoRefresh: toggle(true),
	// Only does anything for Roblox Plus subscribers, so it is on for everyone.
	sendRobux: toggle(true),
	sendRobuxOpenInApp: toggle(false),
	// Both set by the Robux to Cash row in the panel.
	robuxToUSDRate: hidden({ default: "none" }),
	// The amount 1,000 Robux is worth on the Custom rate in the chosen currency.
	robuxToCashCustom: hidden({ default: "" }),
})

export const purchaseSettings = defineSettings("catalog", {
	robuxAfterPurchase: toggle(true),
	buyWithoutReload: toggle(true),
})
