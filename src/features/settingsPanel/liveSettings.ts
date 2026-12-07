import type { SettingPath } from "@/platform/settings"

// test/unit/liveSettings.test.ts checks both lists against the features' own `live` flags.

/** Settings that gate features, every one of them live, so a change restarts or stops them at once. */
export const APPLIES_LIVE: ReadonlySet<string> = new Set<SettingPath>([
	"general.enableContextMenus",
	"general.hideSponsored",
	"navigation.noHamburger",
	"messages.markAllAsRead",
	"messages.pageJump",
	"general.hideChat",
	"general.smallChatButton",
	"general.whatsNew",
	"general.voiceChatStatus",
	"profile.liveTracking",
	"profile.friendLog",
	"itemdetails.itemPreviewer",
	"itemdetails.explorerButton",
	"itemdetails.downloadButton",
	"itemdetails.contentButton",
	"general.slashToSearch",
	"general.streamerMode",
	"navigation.hideMessageCount",
	"navigation.hideRequestCount",
	"inventory.defaultTab",
	"profile.friendsTab",
	"messages.defaultTab",
	"profile.usernameInTitle",
	"avatar.stickyPreview",
	"create.fixPasskeys",
	"groups.hiddenGames",
	"profile.hiddenGames",
	"messages.enabled",
	"navigation.lessPlus",
	"gamedetails.privateGames",
	"gamedetails.whatAmIJoining",
	"profile.avatarDownload",
	"profile.friendLabels",
	"profile.friendRequestFilters",
	"profile.sortFriends",
	"profile.instantJoin",
	"profile.outfitsViewer",
	"profile.profileNotes",
	"profile.wearingGroups",
	"general.richLinks",
])

/** Settings no feature is gated on, which running features read again whenever they change. */
export const READ_LIVE: ReadonlySet<string> = new Set<SettingPath>([
	"general.syncSettings",
	"general.theme",
	"general.robuxToUSDRate",
	"general.robuxToCashCustom",
	"general.hiddenThings",
	"general.hiddenKeywords",
	"general.alwaysShown",
	"navigation.elements",
	"navigation.order",
	"navigation.hiddenItems",
	"home.hiddenSections",
	"general.hoverPreviewMode",
	"profile.activityLimit",
])

/** Whether a change shows without reloading the page. */
export const appliesLive = (path: string): boolean => APPLIES_LIVE.has(path) || READ_LIVE.has(path)
