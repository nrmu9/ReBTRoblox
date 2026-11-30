import type { Feature } from "@/core/features/define"
import { homeBookmarkRowFeature } from "@/feat/bookmarks/homeRow"
import { accurateContinueFeature } from "@/feat/home/accurateContinue"
import { friendTileSubplacesFeature } from "@/feat/home/friendSubplaces"
import {
	favoritesAtTopFeature,
	instantGameHoverActionFeature,
	recommendationPlayerCountFeature,
} from "@/feat/home/hooks"
import { hiddenRowsNoteFeature, homeRowsFeature } from "@/feat/home/rows"
import { homeSectionsFeature } from "@/feat/home/sections"

// Home pages, run from js/pages/home.js; each list starts in order.

export const home = [
	homeRowsFeature,
	homeSectionsFeature,
	hiddenRowsNoteFeature,
	accurateContinueFeature,
	favoritesAtTopFeature,
	recommendationPlayerCountFeature,
	instantGameHoverActionFeature,
	homeBookmarkRowFeature,
	friendTileSubplacesFeature,
] as const satisfies readonly Feature<string, "home">[]
