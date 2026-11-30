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
import { pinnedFriendsListsFeature, profilePinFriendFeature } from "@/feat/profile/pinnedFriends"
import { quickPlayFeature } from "@/feat/quickPlay/tiles"
import { bannedProfileFeature } from "@/feat/hiddenPages/profilePage"
import { avatarDownloadFeature } from "@/feat/profile/avatarDownload"
import { bulkUnfriendFeature } from "@/feat/profile/bulkUnfriend"
import { robloxLayoutCommunitiesFeature } from "@/feat/profile/communityTools"
import { profileExactCountsFeature } from "@/feat/profile/exactCounts"
import { followsYouFeature } from "@/feat/profile/followsYou"
import { friendedFromCardsFeature } from "@/feat/profile/friendedFrom"
import { friendRequestCardsFeature } from "@/feat/profile/friendRequestCards"
import { friendRequestFiltersFeature } from "@/feat/profile/friendRequestFilters"
import { fullFriendsFeature } from "@/feat/profile/fullFriends"
import { avatarMenuFeature, avatarPictureFeature } from "@/feat/profile/layout/avatar"
import { classicHeaderFeature } from "@/feat/profile/layout/classicHeader"
import { embedInventoryFeature } from "@/feat/profile/layout/embedInventory"
import { profileLayoutFeature } from "@/feat/profile/layout/index"
import { lastSeenFeature } from "@/feat/profile/layout/lastSeen"
import { mutualFriendsFeature } from "@/feat/profile/mutualFriends"
import { mutualsTabFeature } from "@/feat/profile/mutualsTab"
import { outfitsViewerFeature } from "@/feat/profile/outfitsViewer"
import { playedTogetherFeature } from "@/feat/profile/playedTogether"
import { profileFactsFeature } from "@/feat/profile/profileFacts"
import { profileNotesFeature } from "@/feat/profile/profileNotes"
import { wearingGroupsFeature } from "@/feat/profile/wearingGroups"
import { quickRemoveFriendsFeature } from "@/feat/quickRemove"
import { friendCardSubplacesFeature, profileSubplaceFeature } from "@/feat/social/subplace"
import { richLinksFeature } from "@/feat/richLinks"
import { robloxExperimentsFeature } from "@/feat/robloxExperiments"
import { robuxAfterPurchaseFeature } from "@/feat/robux/afterPurchase"
import { cacheRobuxAmountFeature, higherRobuxPrecisionFeature } from "@/feat/robux/balanceHooks"
import { buyWithoutReloadFeature } from "@/feat/robux/buyWithoutReload"
import { navbarRobuxCashFeature, reactRobuxToCashFeature } from "@/feat/robux/navbarCash"
import { sendRobuxProfileFeature, sendRobuxSheetFeature } from "@/feat/robux/sendRobux"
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
// Item details, catalog, inventory, avatar editor and hidden item pages
import { adjustAccessoriesFeature } from "@/feat/adjustAccessories"
import {
	catalogHoverPreviewFeature,
	inventoryHoverPreviewFeature,
	itemHoverPreviewFeature,
} from "@/feat/assetTools/hoverPreview"
import { fullRangeBodyColorsFeature } from "@/feat/avatar/bodyColors"
import { avatarHooksFeature, stickyAvatarFeature } from "@/feat/avatar/editorHooks"
import { inventorySearchFeature } from "@/feat/avatar/inventorySearch"
import { catalogOwnedAssetsFeature } from "@/feat/catalog/ownedAssets"
import { hiddenItemPageFeature } from "@/feat/hiddenPages/itemPage"
import { inventoryEmbedFeature } from "@/feat/inventory/embed"
import { inventoryToolsFeature } from "@/feat/inventory/tools"
import {
	itemContentButtonFeature,
	itemDownloadButtonFeature,
	itemExplorerButtonFeature,
} from "@/feat/itemDetails/assetButtons"
import { itemDatesFeature } from "@/feat/itemDetails/dates"
import { itemFavoriteCountFeature } from "@/feat/itemDetails/favoriteCount"
import { itemDetailsHooksFeature } from "@/feat/itemDetails/hooks"
import { itemLegacyCashFeature } from "@/feat/itemDetails/legacyCash"
import { itemPreviewerFeature } from "@/feat/itemDetails/previewer"
import { itemSalesFeature } from "@/feat/itemDetails/sales"
import { itemFactsFeature } from "@/feat/itemFacts"
// Home, communities, transactions, messages, account and Creator pages
import { homeBookmarkRowFeature } from "@/feat/bookmarks/homeRow"
import { bulkUnblockFeature } from "@/feat/bulkUnblock"
import { createAssetOptionsFeature, createDownloadVersionFeature } from "@/feat/create/dashboard"
import { createStoreFeature } from "@/feat/create/store"
import { bulkLeaveFeature } from "@/feat/groups/bulkLeave"
import { communityStatsFeature } from "@/feat/groups/communityStats"
import { groupHoverPreviewFeature } from "@/feat/groups/hoverPreview"
import { groupLayoutClassFeature, groupLayoutFeature, groupMorePillFeature } from "@/feat/groups/layout"
import { groupLeaveButtonsFeature } from "@/feat/groups/leaveButtons"
import { exactMemberCountsFeature } from "@/feat/groups/memberCounts"
import { pendingTabFeature } from "@/feat/groups/pendingTab"
import { groupTrackMenuFeature } from "@/feat/groups/trackMenu"
import { groupHiddenGamesFeature } from "@/feat/hiddenGames/pages"
import { accurateContinueFeature } from "@/feat/home/accurateContinue"
import { friendTileSubplacesFeature } from "@/feat/home/friendSubplaces"
import {
	favoritesAtTopFeature,
	instantGameHoverActionFeature,
	recommendationPlayerCountFeature,
} from "@/feat/home/hooks"
import { hiddenRowsNoteFeature, homeRowsFeature } from "@/feat/home/rows"
import { homeSectionsFeature } from "@/feat/home/sections"
import { messagesLayoutFeature } from "@/feat/messages/layout"
import { markAllAsReadFeature } from "@/feat/messages/markAllAsRead"
import { pageJumpFeature } from "@/feat/messages/pageJump"
import { groupAdminCashFeature, transactionsCashFeature } from "@/feat/robux/pageCash"
import {
	groupPendingSoonFeature,
	pendingSoonFeature,
	spendingBreakdownFeature,
	spendingRefreshFeature,
	totalEarnedFeature,
	totalSpentFeature,
} from "@/feat/spending/pages"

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
	followsYouFeature,
	mutualFriendsFeature,
	profileFactsFeature,
	profilePinFriendFeature,
	profileNotesFeature,
	wearingGroupsFeature,
	avatarDownloadFeature,
	outfitsViewerFeature,
	profileSubplaceFeature,
	playedTogetherFeature,
	sendRobuxProfileFeature,
	robloxLayoutCommunitiesFeature,
	profileExactCountsFeature,
	fullFriendsFeature,
	profileLayoutFeature,
	avatarPictureFeature,
	avatarMenuFeature,
	classicHeaderFeature,
	lastSeenFeature,
	embedInventoryFeature,

	// Friends
	quickRemoveFriendsFeature,
	mutualsTabFeature,
	friendedFromCardsFeature,
	friendRequestCardsFeature,
	friendRequestFiltersFeature,
	friendCardSubplacesFeature,
	bulkUnfriendFeature,

	// Banned profile
	bannedProfileFeature,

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

	// Item details: what pageInit did first, then in the order the onPageLoad wiring ran
	itemHoverPreviewFeature,
	itemDetailsHooksFeature,
	privateGamePassFeature,
	itemFactsFeature,
	itemFavoriteCountFeature,
	itemSalesFeature,
	itemDatesFeature,
	itemPreviewerFeature,
	itemExplorerButtonFeature,
	itemDownloadButtonFeature,
	itemContentButtonFeature,
	itemLegacyCashFeature,

	// Hidden item
	hiddenItemPageFeature,

	// Catalog
	catalogHoverPreviewFeature,
	catalogOwnedAssetsFeature,

	// Inventory
	inventoryEmbedFeature,
	inventoryHoverPreviewFeature,
	inventoryToolsFeature,

	// Avatar editor
	avatarHooksFeature,
	adjustAccessoriesFeature,
	fullRangeBodyColorsFeature,
	inventorySearchFeature,
	stickyAvatarFeature,

	// Home
	homeRowsFeature,
	homeSectionsFeature,
	hiddenRowsNoteFeature,
	accurateContinueFeature,
	favoritesAtTopFeature,
	recommendationPlayerCountFeature,
	instantGameHoverActionFeature,
	homeBookmarkRowFeature,
	friendTileSubplacesFeature,

	// Communities: what pageInit did first, then in the order the onPageLoad wiring ran
	groupHoverPreviewFeature,
	groupLeaveButtonsFeature,
	pendingTabFeature,
	bulkLeaveFeature,
	groupLayoutFeature,
	groupMorePillFeature,
	communityStatsFeature,
	groupTrackMenuFeature,
	exactMemberCountsFeature,
	groupHiddenGamesFeature,
	groupLayoutClassFeature,

	// Community configure
	groupAdminCashFeature,
	groupPendingSoonFeature,

	// Transactions
	transactionsCashFeature,
	spendingRefreshFeature,
	totalSpentFeature,
	totalEarnedFeature,
	spendingBreakdownFeature,
	pendingSoonFeature,

	// Messages
	messagesLayoutFeature,
	markAllAsReadFeature,
	pageJumpFeature,

	// Account
	bulkUnblockFeature,

	// Creator Dashboard and Store
	createAssetOptionsFeature,
	createDownloadVersionFeature,
	createStoreFeature,
] as const satisfies readonly Feature[]

export type FeatureId = (typeof FEATURES)[number]["id"]
