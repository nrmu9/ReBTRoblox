import type { Feature } from "@/core/features/define"
import { activityWarningFeature } from "@/feat/activity/warning"
import { friendLogRecordingFeature, presenceRecordingFeature } from "@/feat/activity/recording"
import { hideSponsoredFeature, noHamburgerFeature } from "@/feat/bodyClasses"
import { gameBookmarkFeature } from "@/feat/bookmarks/gamePage"
import { chatLayoutFeature } from "@/feat/chatLayout"
import { chatSearchFeature } from "@/feat/chatSearch"
import { fastSearchFeature } from "@/feat/fastSearch"
import { quickOutfitsFeature } from "@/feat/game/quickOutfits"
import { profileHiddenGamesFeature } from "@/feat/hiddenGames/pages"
import { hiddenPageRedirectFeature } from "@/feat/hiddenPages/detect"
import { instantJoinFeature } from "@/feat/instantJoin"
import { lessPlusFeature } from "@/feat/lessPlus"
import { createNavigationFeature, navigationFeature } from "@/feat/navigation"
import { privacyTogglesFeature } from "@/feat/privacy/toggles"
import { privateGameRedirectFeature } from "@/feat/privateGames/detect"
import { pinnedFriendsListsFeature } from "@/feat/profile/pinnedFriends"
import { quickPlayFeature } from "@/feat/quickPlay/tiles"
import { richLinksFeature } from "@/feat/richLinks"
import { robloxExperimentsFeature } from "@/feat/robloxExperiments"
import { robuxAfterPurchaseFeature } from "@/feat/robux/afterPurchase"
import { cacheRobuxAmountFeature, higherRobuxPrecisionFeature } from "@/feat/robux/balanceHooks"
import { buyWithoutReloadFeature } from "@/feat/robux/buyWithoutReload"
import { navbarRobuxCashFeature, reactRobuxToCashFeature } from "@/feat/robux/navbarCash"
import { sendRobuxSheetFeature } from "@/feat/robux/sendRobux"
import { whatAmIJoiningFeature } from "@/feat/servers/whatAmIJoining"
import {
	createSettingsMenuFeature,
	createSettingsModalFeature,
	settingsMenuFeature,
	settingsModalFeature,
} from "@/feat/settingsModal"
import {
	createWebpackHookFeature,
	fixChatMessagesFeature,
	hideFriendActivityFeature,
	reactFriendsFeature,
	removeAccessoryLimitsFeature,
} from "@/feat/siteHooks"
import { unfriendAlertsFeature } from "@/feat/unfriendToast"
import { voiceStatusFeature } from "@/feat/voiceStatus"
import { whatsNewFeature } from "@/feat/whatsNew"
// Game details, private game and game pass pages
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
import { statDatesFeature } from "@/feat/game/statDateLabels"
import { storeCashFeature } from "@/feat/game/storeCash"
import { storeSalesFeature } from "@/feat/game/storeSales"
import { subplacesFeature } from "@/feat/game/subplaces"
import { gameTrackMenuFeature } from "@/feat/game/trackMenu"
import { liveStatsFeature, recentServersFeature, yourPlaytimeFeature } from "@/feat/gameStats"
import { unavailableGameFeature } from "@/feat/privateGames/detect"
import { privateGamePassFeature } from "@/feat/privateGames/gamePass"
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

/** Every feature on the feature runtime (src/core/features), started in this order. */
export const FEATURES = [
	// Site-wide, www
	navigationFeature,
	settingsModalFeature,
	activityWarningFeature,
	whatsNewFeature,
	unfriendAlertsFeature,
	privateGameRedirectFeature,
	hiddenPageRedirectFeature,
	reactFriendsFeature,
	reactRobuxToCashFeature,
	whatAmIJoiningFeature,
	noHamburgerFeature,
	hideSponsoredFeature,
	settingsMenuFeature,
	navbarRobuxCashFeature,
	fastSearchFeature,
	robuxAfterPurchaseFeature,
	sendRobuxSheetFeature,
	buyWithoutReloadFeature,
	voiceStatusFeature,
	privacyTogglesFeature,
	hideFriendActivityFeature,
	removeAccessoryLimitsFeature,
	chatLayoutFeature,
	fixChatMessagesFeature,
	chatSearchFeature,
	presenceRecordingFeature,
	friendLogRecordingFeature,
	robloxExperimentsFeature,
	quickPlayFeature,
	pinnedFriendsListsFeature,
	cacheRobuxAmountFeature,
	higherRobuxPrecisionFeature,
	richLinksFeature,
	lessPlusFeature,

	// Site-wide, create
	createNavigationFeature,
	createSettingsModalFeature,
	createSettingsMenuFeature,
	createWebpackHookFeature,

	// Profile
	instantJoinFeature,
	profileHiddenGamesFeature,

	// Game details: what pageInit did first, then in the order the onPageLoad wiring ran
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

	// Private game
	privateGameFeature,

	// Item details
	privateGamePassFeature,
] as const satisfies readonly Feature[]

export type FeatureId = (typeof FEATURES)[number]["id"]
