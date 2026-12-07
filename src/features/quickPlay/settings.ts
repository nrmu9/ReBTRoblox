import { defineSettings, toggle } from "@/platform/settings/declare"

export const quickPlaySettings = defineSettings("general", {
	quickPlay: toggle(true),
	quickPlayServers: toggle(true),
})
