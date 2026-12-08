import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const hidingSettings = defineSettings("general", {
	hiding: toggle(true),
	// Comma separated, newest first: e<universe id>, a<asset id>, b<bundle id>, u<user id>, c<community id>.
	hiddenThings: hidden({ default: "" }),
	// One per line. /pattern/flags is a regular expression.
	hiddenKeywords: hidden({ default: "" }),
	// Games and creators a keyword would otherwise hide, as hiddenThings writes them.
	alwaysShown: hidden({ default: "" }),
})
