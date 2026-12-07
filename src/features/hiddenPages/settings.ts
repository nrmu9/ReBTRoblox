import { defineSettings, toggle } from "@/platform/settings/declare"

export const bannedProfileSettings = defineSettings("profile", {
	bannedProfiles: toggle(true),
})

export const hiddenItemSettings = defineSettings("itemdetails", {
	hiddenItems: toggle(true),
})
