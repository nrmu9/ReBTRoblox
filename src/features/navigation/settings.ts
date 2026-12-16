import { defineSettings, json, toggle } from "@/platform/settings/declare"
import { readStringList, recordOf } from "@/platform/settings/json"
import { readElementStates } from "@/features/navigation/earlyItems"

export const MAX_NAME_LENGTH = 40

export const readName = (value: unknown): string | null =>
	typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH) || null : null

export const navigationSettings = defineSettings("navigation", {
	enabled: toggle(true),
	noHamburger: toggle(true),
	activityMenu: toggle(true),
	// Top bar and sidebar items, edited on the Navigation page.
	elements: json({ default: {}, read: readElementStates }),
	order: json({ default: {}, read: recordOf(readStringList) }),
	hiddenItems: json({ default: {}, read: recordOf(readStringList) }),
	names: json({ default: {}, read: recordOf(recordOf(readName)) }),
	// Off by default: it hides parts of Roblox's own pages.
	lessPlus: toggle(false),
	hideMessageCount: toggle(false),
	hideRequestCount: toggle(false),
})
