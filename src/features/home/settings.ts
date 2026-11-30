import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const homeSettings = defineSettings("home", {
	friendsSecondRow: toggle({
		default: false,
		label: "Show More Friends",
		desc: "Shows a second row of friends",
		panel: { page: "home", order: 10 },
	}),
	friendsShowUsername: toggle({
		default: false,
		label: "Show Friend Usernames",
		desc: "Shows usernames under display names",
		panel: { page: "home", order: 20 },
	}),
	friendPresenceLinks: toggle({
		default: true,
		label: "Link Friend Presence",
		desc: "Lets you click the game a friend is playing",
		panel: { page: "home", order: 30 },
	}),
	hideFriendActivity: toggle({
		default: false,
		label: "Hide Friend Activity",
		desc: "Hides which friends are playing a game",
		panel: { page: "home", order: 40 },
	}),
	favoritesAtTop: toggle({
		default: false,
		label: "Move Favorites to Top",
		desc: "Moves your Favorites row up on Home, right after Continue",
		panel: { page: "home", order: 50 },
	}),
	showRecommendationPlayerCount: toggle({
		default: true,
		label: "Show Player Counts",
		desc: "Shows how many people are playing each game",
		panel: { page: "home", order: 60 },
	}),
	instantGameHoverAction: toggle({
		default: false,
		label: "Instant Game Hover",
		desc: "Shows game details as soon as you hover a game",
		panel: { page: "home", order: 70 },
	}),
	accurateContinue: toggle({
		default: true,
		label: "Accurate Continue",
		desc: "Sorts the Continue row by when you last played each game",
		panel: { page: "home", order: 80 },
	}),
	accurateContinueRefresh: toggle({
		default: false,
		label: "Auto Refresh Continue",
		desc: "Sorts the Continue row again when you come back to Home after playing",
		requires: "home.accurateContinue",
		panel: { page: "home", order: 90 },
	}),
	// JSON list of the Home row topic ids to hide, managed in the Home page
	hiddenRows: hidden({ default: "" }),
	// JSON list of the Home row topic ids in the order to show them
	rowOrder: hidden({ default: "" }),
	hiddenSections: hidden({ default: "" }),
})
