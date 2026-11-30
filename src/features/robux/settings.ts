import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const robuxSettings = defineSettings("general", {
	higherRobuxPrecision: toggle({
		default: true,
		label: "Higher Robux Precision",
		desc: "Shows your full balance instead of shortening it to 1.2K",
		panel: { page: "general", order: 90 },
	}),
	cacheRobuxAmount: toggle({
		default: true,
		label: "Show Robux While Loading",
		desc: "Shows your last balance while the current one loads",
		panel: { page: "general", order: 100 },
	}),
	// Only does anything for Roblox Plus subscribers, so it is on for everyone.
	sendRobux: toggle({
		default: true,
		label: "Send Robux",
		desc: "With Roblox Plus, sends Robux right here on the website: pick Send Robux in the ... menu on someone's profile, or use the Send button on the Buy Robux page. It shows your limits and asks you to confirm the amount and person first",
		panel: { page: "general", order: 170 },
	}),
	sendRobuxOpenInApp: toggle({
		default: false,
		label: "Keep the Open In App Button",
		desc: "Keeps Roblox's own profile menu entry that sends Robux in the Roblox app",
		requires: "general.sendRobux",
		panel: { page: "general", order: 180 },
	}),
	// Both set by the Robux to Cash row in the panel.
	robuxToUSDRate: hidden({ default: "none" }),
	// The amount 1,000 Robux is worth on the Custom rate, in the chosen currency
	robuxToCashCustom: hidden({ default: "" }),
})

export const purchaseSettings = defineSettings("catalog", {
	robuxAfterPurchase: toggle({
		default: true,
		label: "Robux After Purchase",
		desc: "Shows what your balance will be after buying, in Roblox's purchase dialog for items, bundles and game passes",
		requires: "none",
		panel: { page: "catalog", order: 20 },
	}),
	buyWithoutReload: toggle({
		default: true,
		label: "Buy Without Reloading",
		desc: "After buying a game pass, item or bundle, closing Roblox's success dialog updates the page and your Robux in place instead of reloading it",
		requires: "none",
		panel: { page: "catalog", order: 30 },
	}),
})
