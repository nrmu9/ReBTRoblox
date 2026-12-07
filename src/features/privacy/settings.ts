import { defineSettings, toggle } from "@/platform/settings/declare"

export const privacySettings = defineSettings("general", {
	privacyToggles: toggle(true),
})
