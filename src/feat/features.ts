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

	// Game details
	quickOutfitsFeature,
	gameBookmarkFeature,
] as const satisfies readonly Feature[]

export type FeatureId = (typeof FEATURES)[number]["id"]
