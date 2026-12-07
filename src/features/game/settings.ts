import { choice, defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const gameSettings = defineSettings("gamedetails", {
	enabled: toggle({
		default: true,
		label: "Game page features",
		desc: "Turns on ReBTRoblox's changes to game pages",
		panel: { page: "gamedetails", master: true },
	}),
	exactCounts: toggle({
		default: true,
		label: "Exact Visit and Like Counts",
		desc: "Shows exact visits, likes and favorites",
		panel: { page: "gamedetails", order: 10 },
	}),
	liveStats: toggle({
		default: true,
		label: "Live Stats",
		desc: "Keeps players, visits, favorites and likes up to date while the page is open",
		panel: { page: "gamedetails", order: 20 },
	}),
	yourPlaytime: toggle({
		default: true,
		label: "Your Playtime and Servers",
		desc: "Shows how long you've played a game and which servers you were in recently",
		requires: "profile.lastSeen",
		panel: { page: "gamedetails", order: 30 },
	}),
	placeVersion: toggle({
		default: true,
		label: "Game Version",
		desc: "Shows the version a place is on with the game's stats. Useful for developers",
		panel: { page: "gamedetails", order: 50 },
	}),
	devProducts: toggle({
		default: true,
		label: "View Developer Products",
		desc: "Shows all of a game's developer products in its Store tab",
		panel: { page: "gamedetails", order: 60 },
	}),
	subplaces: toggle({
		default: true,
		label: "Subplaces",
		desc: "Adds a tab that lists the other places in a game, with a link to each",
		panel: { page: "gamedetails", order: 70 },
	}),
	subplacesSort: toggle({
		default: true,
		label: "Sorting",
		desc: "Lets you sort the Subplaces tab by name, date or last update",
		requires: "gamedetails.subplaces",
		panel: { page: "gamedetails", order: 80 },
	}),
	previewVideos: choice({
		default: "paused",
		options: [
			["paused", "Don't autoplay"],
			["autoplay", "Autoplay"],
			["hidden", "Hide"],
		],
		label: "Preview Videos",
		desc: "How trailers on game pages behave",
		panel: { page: "gamedetails", order: 250 },
	}),
	showBadgeOwned: toggle({
		default: true,
		label: "Highlight Owned Badges",
		desc: "Marks badges you already have",
		panel: { page: "gamedetails", order: 260 },
	}),
	compareBadges: toggle({
		default: true,
		label: "Compare Badges",
		desc: "Lets you enter someone's username to see which of a game's badges they have and when they earned each",
		panel: { page: "gamedetails", order: 265 },
	}),
	compactBadgeStats: toggle({
		default: true,
		label: "Compact Badge Stats",
		desc: "Shows badge stats in less space",
		panel: { page: "gamedetails", order: 270 },
	}),
	badgeSort: toggle({
		default: true,
		label: "Badge Sorting",
		desc: "Sorts a game's badges by rarity, date, how many won them, or the ones you own first, and shows them as a list or a grid",
		panel: { page: "gamedetails", order: 280 },
	}),
	// The badge order and layout last picked on a game page.
	badgeSortBy: hidden({ default: "default" }),
	badgeGrid: hidden({ default: false }),
	storeSales: toggle({
		default: true,
		label: "Store Sales and Filters",
		desc: "Shows discounts with the old price crossed out, Roblox Shop offers, and filters for passes and products on sale, off sale, or in the in-experience shop",
		panel: { page: "gamedetails", order: 330 },
	}),
	exactDates: toggle({
		default: true,
		label: "Exact Created and Updated Dates",
		desc: "Shows the date and time a game was made and last updated, with more when you point at them",
		panel: { page: "gamedetails", order: 340 },
	}),
	gameEvents: toggle({
		default: true,
		label: "Past Events and RSVPs",
		desc: "Adds a game's past events and shows how many are going to each event",
		panel: { page: "gamedetails", order: 350 },
	}),
})

export const dislikeSettings = defineSettings("home", {
	hideDisliked: toggle({
		default: false,
		label: "Hide Disliked Games",
		desc: "Hides games you disliked from Home, Charts and search. It picks up your dislikes as you vote on games",
		panel: { page: "general", order: 20 },
	}),
})
