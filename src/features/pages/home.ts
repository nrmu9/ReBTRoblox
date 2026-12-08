import type { Feature } from "@/runtime/define"
import { homeBookmarkRowFeature } from "@/features/bookmarks/homeRow"
import { accurateContinueFeature } from "@/features/home/accurateContinue"
import { friendTileSubplacesFeature } from "@/features/home/friendSubplaces"
import {
	favoritesAtTopFeature,
	instantGameHoverActionFeature,
	recommendationPlayerCountFeature,
} from "@/features/home/hooks"
import { hiddenRowsNoteFeature, homeRowsFeature } from "@/features/home/rows"
import { homeSectionsFeature } from "@/features/home/sections"

// Home pages, run from js/pages/home.js. Each list starts in order.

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
