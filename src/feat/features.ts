import type { Feature, SiteName } from "@/core/features/define"
import type { PageFeatureList, PageWithFeatures } from "@/feat/pageGroups"
import { friendLogRecordingFeature, presenceRecordingFeature } from "@/feat/activity/recording"
import { activityWarningFeature } from "@/feat/activity/warning"
import { hideSponsoredFeature, noHamburgerFeature } from "@/feat/bodyClasses"
import { chatLayoutFeature } from "@/feat/chatLayout"
import { chatSearchFeature } from "@/feat/chatSearch"
import { fastSearchFeature } from "@/feat/fastSearch"
import { hiddenPageRedirectFeature } from "@/feat/hiddenPages/detect"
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

/** Site-wide features, in main.js from the start and started in this order. */
export const SITE_FEATURES = [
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
] as const satisfies readonly Feature<string, SiteName>[]

type PageFeature = { [P in PageWithFeatures]: PageFeatureList<P>[number] }[PageWithFeatures]

/** Every feature: these site-wide ones, and each page's, which come with that page (src/feat/pageGroups.ts). */
export type FeatureId = (typeof SITE_FEATURES)[number]["id"] | PageFeature["id"]
