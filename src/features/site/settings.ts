import { defineSettings, hidden, json, toggle } from "@/platform/settings/declare"
import { readSavedExperiments } from "@/features/settingsPanel/savedExperiments"

/** Site-wide features: src/features/site, and the general ones of other areas. */
export const siteSettings = defineSettings("general", {
	themeHotReload: hidden({ default: false }),

	hideSponsored: toggle(false),
	fastSearch: toggle(true),
	fastSearchGames: toggle(true),
	fastSearchItems: toggle(true),
	fastSearchHistory: toggle(true),
	slashToSearch: toggle(true),
	voiceChatStatus: toggle(true),
	enableContextMenus: toggle(true),
	twelveHourClock: toggle(false),
	streamerMode: toggle(false),
	quickRemove: toggle(true),
	bulkUnblock: toggle(true),
	richLinks: toggle(true),
	missingPictures: toggle(true),
	whatsNew: toggle(true),
	rateLimitNotice: toggle(true),

	hideChat: toggle(false),
	smallChatButton: toggle(true),
	classicChat: toggle(false),
	fixChatMessages: toggle(true),
	chatSearch: toggle(true),

	// Roblox experiment overrides, edited on the Experiments page.
	experiments: json({ default: {}, read: readSavedExperiments }),

	syncSettings: toggle(true),
})
