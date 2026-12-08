import type { Feature } from "@/runtime/define"
import { gameBookmarkFeature } from "@/features/bookmarks/gamePage"
import { badgeOwnedFeature, badgeRowsFeature, compactBadgeStatsFeature } from "@/features/game/badges"
import { badgeSortFeature } from "@/features/game/badgeSort"
import { badgeCompareFeature } from "@/features/game/badgeCompare"
import { gameContextMenuFeature } from "@/features/game/contextMenu"
import { devProductsFeature } from "@/features/game/devProducts"
import { dislikeTrackingFeature } from "@/features/game/dislikes"
import { gameEventsFeature } from "@/features/game/events"
import { exactCountsFeature } from "@/features/game/exactCounts"
import { gameLayoutFeature, gameReactHooksFeature, universeBoxFeature } from "@/features/game/layout"
import { placeDownloadFeature } from "@/features/game/placeDownload"
import { placeVersionFeature } from "@/features/game/placeVersion"
import { pausePreviewVideosFeature } from "@/features/game/previewVideos"
import { statDatesFeature } from "@/features/game/statDateLabels"
import { storeCashFeature } from "@/features/game/storeCash"
import { storeSalesFeature } from "@/features/game/storeSales"
import { subplacesFeature } from "@/features/game/subplaces"
import { gameTrackMenuFeature } from "@/features/game/trackMenu"
import { gameHideMenuFeature } from "@/features/hiding/gameMenu"
import { liveStatsFeature, recentServersFeature, yourPlaytimeFeature } from "@/features/game/gameStats"
import { unavailableGameFeature } from "@/features/privateGames/detect"
import { privateGameFeature } from "@/features/privateGames/page"
import { hidePrivateServersFeature } from "@/features/servers/hidePrivateServers"
import { joinSmallestFeature } from "@/features/servers/joinSmallest"
import { privateServerListFeature } from "@/features/servers/privateServers"
import { autoFriendsAllowedFeature, privateServerToolsFeature } from "@/features/servers/privateServerTools"
import { regionPlayFeature } from "@/features/servers/regionPlay"
import { serverFiltersFeature } from "@/features/servers/serverFilters"
import { pagedServersFeature, serverRegionsFeature } from "@/features/servers/serverHooks"
import { serverLinksFeature } from "@/features/servers/serverLinks"
import { gameSpentFeature } from "@/features/spending/gameSpent"

// Game and private game pages, run from js/pages/game.js. Each list starts in order.

export const gamedetails = [
	pagedServersFeature,
	gameReactHooksFeature,
	serverRegionsFeature,
	autoFriendsAllowedFeature,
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
	gameHideMenuFeature,
	gameContextMenuFeature,
	badgeRowsFeature,
	compactBadgeStatsFeature,
	badgeOwnedFeature,
	pausePreviewVideosFeature,
	universeBoxFeature,
	statDatesFeature,
	badgeSortFeature,
	badgeCompareFeature,
	privateServerToolsFeature,
	hidePrivateServersFeature,
	storeSalesFeature,
	gameEventsFeature,
] as const satisfies readonly Feature<string, "gamedetails">[]

export const privategame = [privateGameFeature] as const satisfies readonly Feature<string, "privategame">[]
