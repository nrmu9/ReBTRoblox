import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const navigationSettings = defineSettings("navigation", {
	enabled: toggle({
		default: true,
		label: "Customize navigation",
		desc: "Uses your order and hidden items below for the top bar and sidebar",
		panel: { page: "navigation", master: true },
	}),
	noHamburger: toggle({
		default: true,
		label: "Keep Sidebar Open",
		desc: "Keeps the sidebar open on wide screens",
		requires: "none",
		panel: { page: "navigation", order: 10 },
	}),
	activityMenu: toggle({
		default: true,
		label: "Activity in Account Menu",
		desc: "Adds an Activity button to the gear menu that opens the Activity panel",
		panel: { page: "navigation", order: 20 },
	}),
	// The top bar and sidebar items, their order and the hidden ones, edited on the Navigation page.
	elements: hidden({ default: "" }),
	order: hidden({ default: "" }),
	hiddenItems: hidden({ default: "" }),
	// Off by default: it hides parts of Roblox's own pages.
	lessPlus: toggle({
		default: false,
		label: "Fewer Roblox Plus Ads",
		desc: "Hides the Subscribe to Roblox Plus card in the sidebar and the Plus offers on the Robux page and private servers. Nothing changes if you have Plus",
		requires: "none",
		panel: { page: "navigation", order: 30 },
	}),
	hideMessageCount: toggle({
		default: false,
		label: "Hide Unread Messages Count",
		desc: "Hides the number of unread messages in the sidebar, top bar and menus",
		requires: "none",
		panel: { page: "navigation", order: 33 },
	}),
	hideRequestCount: toggle({
		default: false,
		label: "Hide Friend Requests Count",
		desc: "Hides the number of friend requests in the sidebar, top bar, menus and on the Requests tab",
		requires: "none",
		panel: { page: "navigation", order: 36 },
	}),
})
