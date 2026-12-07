import { defineSettingsText } from "@/platform/settings/text"
import { homeSettings } from "@/features/home/settings"

export const homeSettingsText = defineSettingsText(homeSettings, {
	friendsSecondRow: {
		label: "Show More Friends",
		desc: "Shows a second row of friends",
		panel: { page: "home", order: 10 },
	},
	friendsShowUsername: {
		label: "Show Friend Usernames",
		desc: "Shows usernames under display names",
		panel: { page: "home", order: 20 },
	},
	friendPresenceLinks: {
		label: "Link Friend Presence",
		desc: "Lets you click the game a friend is playing",
		panel: { page: "home", order: 30 },
	},
	hideFriendActivity: {
		label: "Hide Friend Activity",
		desc: "Hides which friends are playing a game",
		panel: { page: "home", order: 40 },
	},
	favoritesAtTop: {
		label: "Move Favorites to Top",
		desc: "Moves your Favorites row up on Home, right after Continue",
		panel: { page: "home", order: 50 },
	},
	showRecommendationPlayerCount: {
		label: "Show Player Counts",
		desc: "Shows how many people are playing each game",
		panel: { page: "home", order: 60 },
	},
	instantGameHoverAction: {
		label: "Instant Game Hover",
		desc: "Shows game details as soon as you hover a game",
		panel: { page: "home", order: 70 },
	},
	accurateContinue: {
		label: "Accurate Continue",
		desc: "Sorts the Continue row by when you last played each game",
		panel: { page: "home", order: 80 },
	},
	accurateContinueRefresh: {
		label: "Auto Refresh Continue",
		desc: "Sorts the Continue row again when you come back to Home after playing",
		requires: "home.accurateContinue",
		panel: { page: "home", order: 90 },
	},
})
