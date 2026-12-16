import { defineSettings, hidden, json, toggle } from "@/platform/settings/declare"
import { readStringList } from "@/platform/settings/json"

export const quickPlaySettings = defineSettings("general", {
	quickPlay: toggle(true),
	quickPlayServers: hidden({ default: true }),
	quickPlayOrder: json({ default: [], read: readStringList }),
	quickPlayHidden: json({ default: [], read: readStringList }),
})
