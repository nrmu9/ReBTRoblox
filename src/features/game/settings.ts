import { choice, defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const gameSettings = defineSettings("gamedetails", {
	enabled: toggle(true),
	exactCounts: toggle(true),
	liveStats: toggle(true),
	yourPlaytime: toggle(true),
	placeVersion: toggle(true),
	devProducts: toggle(true),
	subplaces: toggle(true),
	subplacesSort: toggle(true),
	previewVideos: choice(["paused", "autoplay", "hidden"], "paused"),
	showBadgeOwned: toggle(true),
	compareBadges: toggle(true),
	compactBadgeStats: toggle(true),
	badgeSort: toggle(true),
	// The badge order and layout last picked on a game page.
	badgeSortBy: hidden({ default: "default" }),
	badgeGrid: hidden({ default: false }),
	storeSales: toggle(true),
	exactDates: toggle(true),
	gameEvents: toggle(true),
})

export const dislikeSettings = defineSettings("home", {
	hideDisliked: toggle(false),
})
