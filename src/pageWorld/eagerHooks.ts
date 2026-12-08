import type { InjectedName } from "@/platform/messages"
import type { SettingPath } from "@/platform/settings"

// Hooks that only install, in install order. DOM work here would run once on an empty page.
// The names after each hook are the settings that gate it.
// A feature with page: { name, eager: true } takes its settings from this list.
export const EAGER_HOOKS = [
	["avatar", "avatar.enabled"],
	["fullRangeBodyColors", "avatar.enabled", "avatar.fullRangeBodyColors"],
	["adjustAccessories", "avatar.enabled", "avatar.adjustAccessories"],
	["showOwnedAssets", "catalog.enabled", "catalog.showOwnedAssets"],
	["initReactRobuxToCash", "general.robuxToUSDRate"],
	["cacheRobuxAmount", "general.cacheRobuxAmount"],
	["higherRobuxPrecision", "general.higherRobuxPrecision"],
	["hideFriendActivity", "home.hideFriendActivity"],
	["homeRows"],
	["accurateContinue", "home.accurateContinue"],
	["robloxResponses"],
	["missingPictures", "general.missingPictures"],
	["friendActions", "profile.friendLog"],
	["filterGames"],
	["filterItems"],
	["filterSearchGames"],
	["ignoreR6Warning"],
	["hijackAuth"],
	["webpackHook", "create.enabled"],
	["removeAccessoryLimits", "avatar.removeAccessoryLimits"],
	["createAssetOptions", "create.enabled", "create.assetOptions"],
	["createDownloadVersion", "create.enabled", "create.downloadVersion"],
	["marketplacePageChanged", "create.enabled"],
	["gamedetails", "gamedetails.enabled"],
	["groupsModifyLayout", "groups.enabled", "groups.modifyLayout"],
	["showRecommendationPlayerCount", "home.showRecommendationPlayerCount"],
	["instantGameHoverAction", "home.instantGameHoverAction"],
	["itemdetails", "itemdetails.enabled"],
	["money", "general.robuxToUSDRate"],
	["profile", "profile.enabled"],
	["fastsearch", "general.fastSearch"],
	["fixChatMessages"],
	["markHydrated"],
	["navigation", "navigation.enabled"],
	["voiceStatus"],
	["buyWithoutReload", "catalog.buyWithoutReload"],
	["bookmarksRow", "general.bookmarks"],
	["inventorySort", "inventory.enabled", "inventory.sortAndDates"],
] as const satisfies readonly (readonly [InjectedName, ...SettingPath[]])[]

export type EagerHookName = (typeof EAGER_HOOKS)[number][0]

/** The settings that gate an eager hook, and so the feature that owns it. */
export const eagerHookSettings = (name: EagerHookName): readonly SettingPath[] => {
	const [, ...paths] = EAGER_HOOKS.find(([hook]) => hook === name) ?? [name]
	return paths
}
