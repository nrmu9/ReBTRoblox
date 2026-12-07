import { defineSettings, toggle } from "@/platform/settings/declare"

export const catalogSettings = defineSettings("catalog", {
	enabled: toggle(true),
	showOwnedAssets: toggle(false),
})
