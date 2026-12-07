import { defineSettings, json, toggle } from "@/platform/settings/declare"
import { readStringList } from "@/platform/settings/json"

export const homeSettings = defineSettings("home", {
	friendsSecondRow: toggle(false),
	friendsShowUsername: toggle(false),
	friendPresenceLinks: toggle(true),
	hideFriendActivity: toggle(false),
	favoritesAtTop: toggle(false),
	showRecommendationPlayerCount: toggle(true),
	instantGameHoverAction: toggle(false),
	accurateContinue: toggle(true),
	accurateContinueRefresh: toggle(false),
	// The Home row topic ids to hide, managed in the Home page
	hiddenRows: json({ default: [], read: readStringList }),
	// The Home row topic ids in the order to show them
	rowOrder: json({ default: [], read: readStringList }),
	hiddenSections: json({ default: [], read: readStringList }),
})
