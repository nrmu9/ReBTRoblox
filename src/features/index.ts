import type { Feature, SiteName } from "@/runtime/define"
import type { PageFeatureList, PageWithFeatures } from "@/features/pageGroups"
import { friendLogRecordingFeature, presenceRecordingFeature } from "@/features/activity/recording"
import { activityWarningFeature } from "@/features/activity/warning"
import { hideSponsoredFeature, noHamburgerFeature } from "@/features/site/bodyClasses"
import { chatLayoutFeature } from "@/features/chat/chatLayout"
import { chatSearchFeature } from "@/features/chat/chatSearch"
import { fastSearchFeature } from "@/features/search/fastSearch"
import { slashSearchFeature } from "@/features/search/slashSearch"
import { messagesTabLinksFeature } from "@/features/messages/tabLinks"
import { hiddenPageRedirectFeature } from "@/features/hiddenPages/detect"
import { lessPlusFeature } from "@/features/navigation/lessPlus"
import { createNavigationFeature, navigationFeature } from "@/features/navigation/navigation"
import { privacyTogglesFeature } from "@/features/privacy/toggles"
import { privateGameRedirectFeature } from "@/features/privateGames/detect"
import { pinnedFriendsListsFeature } from "@/features/profile/pinnedFriends"
import { friendTileLabelsFeature } from "@/features/profile/labelTiles"
import { quickPlayFeature } from "@/features/quickPlay/tiles"
import { hidingCreatorGamesFeature } from "@/features/hiding/creatorGames"
import { hidingSweepFeature } from "@/features/hiding/sweep"
import { richLinksFeature } from "@/features/site/richLinks"
import { missingPicturesFeature } from "@/features/site/missingPictures"
import { robloxExperimentsFeature } from "@/features/settingsPanel/robloxExperiments"
import { robuxAfterPurchaseFeature } from "@/features/robux/afterPurchase"
import { cacheRobuxAmountFeature, higherRobuxPrecisionFeature } from "@/features/robux/balanceHooks"
import { robuxAutoRefreshFeature } from "@/features/robux/autoRefresh"
import { buyWithoutReloadFeature } from "@/features/robux/buyWithoutReload"
import { navbarRobuxCashFeature, reactRobuxToCashFeature } from "@/features/robux/navbarCash"
import { sendRobuxSheetFeature } from "@/features/robux/sendRobux"
import { whatAmIJoiningFeature } from "@/features/servers/whatAmIJoining"
import {
	createSettingsMenuFeature,
	createSettingsModalFeature,
	settingsMenuFeature,
	settingsModalFeature,
} from "@/features/settingsPanel/settingsModal"
import {
	createWebpackHookFeature,
	fixChatMessagesFeature,
	hideFriendActivityFeature,
	reactFriendsFeature,
	removeAccessoryLimitsFeature,
} from "@/features/site/siteHooks"
import { unfriendAlertsFeature } from "@/features/activity/unfriendNotice"
import { voiceStatusFeature } from "@/features/chat/voiceStatus"
import { whatsNewFeature } from "@/features/whatsNew/whatsNew"
import { creatorHubPasskeysFeature } from "@/features/creatorHubPasskeys/feature"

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
	slashSearchFeature,
	messagesTabLinksFeature,
	robuxAfterPurchaseFeature,
	sendRobuxSheetFeature,
	buyWithoutReloadFeature,
	robuxAutoRefreshFeature,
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
	hidingCreatorGamesFeature,
	hidingSweepFeature,
	pinnedFriendsListsFeature,
	friendTileLabelsFeature,
	cacheRobuxAmountFeature,
	higherRobuxPrecisionFeature,
	richLinksFeature,
	missingPicturesFeature,
	lessPlusFeature,

	// Site-wide, create
	createNavigationFeature,
	createSettingsModalFeature,
	createSettingsMenuFeature,
	createWebpackHookFeature,
	creatorHubPasskeysFeature,
] as const satisfies readonly Feature<string, SiteName>[]

type PageFeature = { [P in PageWithFeatures]: PageFeatureList<P>[number] }[PageWithFeatures]

/** Site-wide features plus each page's own, which load with that page (src/features/pageGroups.ts). */
export type FeatureId = (typeof SITE_FEATURES)[number]["id"] | PageFeature["id"]
