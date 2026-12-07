import { defineSettings, json, toggle } from "@/platform/settings/declare"
import { readStringList, recordOf } from "@/platform/settings/json"
import { readElementStates } from "@/features/navigation/earlyItems"

export const navigationSettings = defineSettings("navigation", {
	enabled: toggle(true),
	noHamburger: toggle(true),
	activityMenu: toggle(true),
	// The top bar and sidebar items, their order and the hidden ones, edited on the Navigation page.
	elements: json({ default: {}, read: readElementStates }),
	order: json({ default: {}, read: recordOf(readStringList) }),
	hiddenItems: json({ default: {}, read: recordOf(readStringList) }),
	// Off by default: it hides parts of Roblox's own pages.
	lessPlus: toggle(false),
	hideMessageCount: toggle(false),
	hideRequestCount: toggle(false),
})
