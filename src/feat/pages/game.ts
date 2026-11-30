import type { Feature } from "@/core/features/define"
import { gameBookmarkFeature } from "@/feat/bookmarks/gamePage"
import { badgeOwnedFeature, badgeRowsFeature, compactBadgeStatsFeature } from "@/feat/game/badges"
import { badgeSortFeature } from "@/feat/game/badgeSort"
import { gameContextMenuFeature } from "@/feat/game/contextMenu"
import { devProductsFeature } from "@/feat/game/devProducts"
import { dislikeTrackingFeature } from "@/feat/game/dislikes"
import { gameEventsFeature } from "@/feat/game/events"
import { exactCountsFeature } from "@/feat/game/exactCounts"
import { gameLayoutFeature, gameReactHooksFeature, universeBoxFeature } from "@/feat/game/layout"
import { placeDownloadFeature } from "@/feat/game/placeDownload"
import { placeVersionFeature } from "@/feat/game/placeVersion"
import { pausePreviewVideosFeature } from "@/feat/game/previewVideos"
import { quickOutfitsFeature } from "@/feat/game/quickOutfits"
import { statDatesFeature } from "@/feat/game/statDateLabels"
import { storeCashFeature } from "@/feat/game/storeCash"
import { storeSalesFeature } from "@/feat/game/storeSales"
import { subplacesFeature } from "@/feat/game/subplaces"
import { gameTrackMenuFeature } from "@/feat/game/trackMenu"
import { liveStatsFeature, recentServersFeature, yourPlaytimeFeature } from "@/feat/gameStats"
import { unavailableGameFeature } from "@/feat/privateGames/detect"
import { privateGameFeature } from "@/feat/privateGames/page"
import { hidePrivateServersFeature } from "@/feat/servers/hidePrivateServers"
import { joinSmallestFeature } from "@/feat/servers/joinSmallest"
import { privateServerListFeature } from "@/feat/servers/privateServers"
import { autoFriendsAllowedFeature, privateServerToolsFeature } from "@/feat/servers/privateServerTools"
import { regionPlayFeature } from "@/feat/servers/regionPlay"
import { serverFiltersFeature } from "@/feat/servers/serverFilters"
import { pagedServersFeature, serverRegionsFeature } from "@/feat/servers/serverHooks"
import { serverLinksFeature } from "@/feat/servers/serverLinks"
import { gameSpentFeature } from "@/feat/spending/gameSpent"

// Game and private game pages, run from js/pages/game.js; each list starts in order.

export const gamedetails = [
	pagedServersFeature,
	gameReactHooksFeature,
	serverRegionsFeature,
	autoFriendsAllowedFeature,
	quickOutfitsFeature,
	gameBookmarkFeature,
	unavailableGameFeature,
	dislikeTrackingFeature,
	liveStatsFeature,
	yourPlaytimeFeature,
	recentServersFeature,
	gameSpentFeature,
	joinSmallestFeature,
	serverLinksFeature,
	storeCashFeature,
	placeDownloadFeature,
	exactCountsFeature,
	privateServerListFeature,
	placeVersionFeature,
	regionPlayFeature,
	serverFiltersFeature,
	devProductsFeature,
	subplacesFeature,
	gameLayoutFeature,
	gameTrackMenuFeature,
	gameContextMenuFeature,
	badgeRowsFeature,
	compactBadgeStatsFeature,
	badgeOwnedFeature,
	pausePreviewVideosFeature,
	universeBoxFeature,
	statDatesFeature,
	badgeSortFeature,
	privateServerToolsFeature,
	hidePrivateServersFeature,
	storeSalesFeature,
	gameEventsFeature,
] as const satisfies readonly Feature<string, "gamedetails">[]

export const privategame = [privateGameFeature] as const satisfies readonly Feature<string, "privategame">[]
