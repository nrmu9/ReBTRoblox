import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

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
	// JSON list of the Home row topic ids to hide, managed in the Home page
	hiddenRows: hidden({ default: "" }),
	// JSON list of the Home row topic ids in the order to show them
	rowOrder: hidden({ default: "" }),
	hiddenSections: hidden({ default: "" }),
})
