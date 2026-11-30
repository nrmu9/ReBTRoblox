import { defineFeature } from "@/core/features/define"

// Home changes made in the page world, on Roblox's own React rows.

export const favoritesAtTopFeature = defineFeature({
	id: "favoritesAtTop",
	settings: "home.favoritesAtTop",
	pages: "home",
	page: { name: "favoritesAtTop" },
})

export const recommendationPlayerCountFeature = defineFeature({
	id: "recommendationPlayerCount",
	settings: "home.showRecommendationPlayerCount",
	pages: "home",
	page: { name: "showRecommendationPlayerCount", eager: true },
})

export const instantGameHoverActionFeature = defineFeature({
	id: "instantGameHoverAction",
	settings: "home.instantGameHoverAction",
	pages: "home",
	page: { name: "instantGameHoverAction", eager: true },
})
