import { defineSettingsText } from "@/platform/settings/text"
import { navigationSettings } from "@/features/navigation/settings"

export const navigationSettingsText = defineSettingsText(navigationSettings, {
	enabled: {
		label: "Customize navigation",
		desc: "Uses your order, names and hidden items below for the top bar and sidebar",
		panel: { page: "navigation", master: true },
	},
	noHamburger: {
		label: "Keep Sidebar Open",
		desc: "Keeps the sidebar open on wide screens",
		requires: "none",
		panel: { page: "navigation", order: 10 },
	},
	activityMenu: {
		label: "Activity in Account Menu",
		desc: "Adds an Activity button to the gear menu that opens the Activity panel",
		panel: { page: "navigation", order: 20 },
	},
	lessPlus: {
		label: "Fewer Roblox Plus Ads",
		desc: "Hides the Subscribe to Roblox Plus card in the sidebar and the Plus offers on the Robux page and private servers. Nothing changes if you have Plus",
		requires: "none",
		panel: { page: "navigation", order: 30 },
	},
	hideMessageCount: {
		label: "Hide Unread Messages Count",
		desc: "Hides the number of unread messages in the sidebar, top bar and menus",
		requires: "none",
		panel: { page: "navigation", order: 33 },
	},
	hideRequestCount: {
		label: "Hide Friend Requests Count",
		desc: "Hides the number of friend requests in the sidebar, top bar, menus and on the Requests tab",
		requires: "none",
		panel: { page: "navigation", order: 36 },
	},
})
