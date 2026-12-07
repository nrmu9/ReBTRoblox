import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const navigationSettings = defineSettings("navigation", {
	enabled: toggle(true),
	noHamburger: toggle(true),
	activityMenu: toggle(true),
	// The top bar and sidebar items, their order and the hidden ones, edited on the Navigation page.
	elements: hidden({ default: "" }),
	order: hidden({ default: "" }),
	hiddenItems: hidden({ default: "" }),
	// Off by default: it hides parts of Roblox's own pages.
	lessPlus: toggle(false),
	hideMessageCount: toggle(false),
	hideRequestCount: toggle(false),
})
