import { defineSettings, toggle } from "@/platform/settings/declare"

export const itemFactSettings = defineSettings("itemdetails", {
	partOfBundle: toggle(true),
	previousPrice: toggle(true),
	ownedSince: toggle(true),
	lastEquipped: toggle(true),
	friendsOwn: toggle(true),
})
