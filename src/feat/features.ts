import type { Feature } from "@/core/features/define"
import { gameBookmarkFeature } from "@/feat/bookmarks/gamePage"
import { quickOutfitsFeature } from "@/feat/game/quickOutfits"
import { profileHiddenGamesFeature } from "@/feat/hiddenGames/pages"
import { instantJoinFeature } from "@/feat/instantJoin"
import { lessPlusFeature } from "@/feat/lessPlus"
import { richLinksFeature } from "@/feat/richLinks"
import { cacheRobuxAmountFeature, higherRobuxPrecisionFeature } from "@/feat/robux/balanceHooks"

/** Every feature on the feature runtime (src/core/features), started in this order. */
export const FEATURES = [
	// Site-wide
	cacheRobuxAmountFeature,
	higherRobuxPrecisionFeature,
	richLinksFeature,
	lessPlusFeature,

	// Profile
	instantJoinFeature,
	profileHiddenGamesFeature,

	// Game details
	quickOutfitsFeature,
	gameBookmarkFeature,
] as const satisfies readonly Feature[]

export type FeatureId = (typeof FEATURES)[number]["id"]
