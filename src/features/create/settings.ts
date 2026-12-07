import { defineSettings, toggle } from "@/platform/settings/declare"

export const createSettings = defineSettings("create", {
	enabled: toggle(true),
	assetOptions: toggle(false),
	downloadVersion: toggle(true),
	fixPasskeys: toggle(true),
})
