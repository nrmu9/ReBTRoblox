import { defineSettingsText } from "@/platform/settings/text"
import { robuxSettings, purchaseSettings } from "@/features/robux/settings"

export const robuxSettingsText = defineSettingsText(robuxSettings, {
	higherRobuxPrecision: {
		label: "Higher Robux Precision",
		desc: "Shows your full balance instead of shortening it to 1.2K",
		panel: { page: "general", order: 90 },
	},
	cacheRobuxAmount: {
		label: "Show Robux While Loading",
		desc: "Shows your last balance while the current one loads",
		panel: { page: "general", order: 100 },
	},
	robuxAutoRefresh: {
		label: "Keep Robux Up to Date",
		desc: "Updates your balance when you come back to a tab or buy something in another one. Roblox's purchase dialogs use the new balance too, so you can buy without a reload",
		panel: { page: "general", order: 105 },
	},
	sendRobux: {
		label: "Send Robux",
		desc: "With Roblox Plus, lets you send Robux on the website. Pick Send Robux in the ... menu on someone's profile, or use the Send button on the Buy Robux page. It shows your limits and asks you to confirm the amount and person first",
		panel: { page: "general", order: 170 },
	},
	sendRobuxOpenInApp: {
		label: "Keep the Open in App Button",
		desc: "Keeps Roblox's own profile menu entry that sends Robux in the Roblox app",
		requires: "general.sendRobux",
		panel: { page: "general", order: 180 },
	},
})

export const purchaseSettingsText = defineSettingsText(purchaseSettings, {
	robuxAfterPurchase: {
		label: "Robux After Purchase",
		desc: "Shows what your balance will be after buying. It appears in Roblox's purchase dialog for items, bundles and game passes",
		requires: "none",
		panel: { page: "catalog", order: 20 },
	},
	buyWithoutReload: {
		label: "Buy Without Reloading",
		desc: "After you buy a game pass, item or bundle, closing Roblox's success dialog updates the page and your Robux without a reload",
		requires: "none",
		panel: { page: "catalog", order: 30 },
	},
})
