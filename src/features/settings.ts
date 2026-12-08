import { activitySettings } from "@/features/activity/settings"
import { assetToolSettings, previewSettings } from "@/features/assetTools/settings"
import { avatarSettings } from "@/features/avatar/settings"
import { bookmarkSettings } from "@/features/bookmarks/settings"
import { catalogSettings } from "@/features/catalog/settings"
import { createSettings } from "@/features/create/settings"
import { dislikeSettings, gameSettings } from "@/features/game/settings"
import { groupSettings } from "@/features/groups/settings"
import { hidingSettings } from "@/features/hiding/settings"
import { groupHiddenGameSettings, profileHiddenGameSettings } from "@/features/hiddenGames/settings"
import { bannedProfileSettings, hiddenItemSettings } from "@/features/hiddenPages/settings"
import { homeSettings } from "@/features/home/settings"
import { inventorySettings } from "@/features/inventory/settings"
import { itemDetailSettings } from "@/features/itemDetails/settings"
import { itemFactSettings } from "@/features/itemFacts/settings"
import { messageSettings } from "@/features/messages/settings"
import { navigationSettings } from "@/features/navigation/settings"
import { privacySettings } from "@/features/privacy/settings"
import { privateGameSettings, privatePassSettings } from "@/features/privateGames/settings"
import { profileSettings } from "@/features/profile/settings"
import { quickPlaySettings } from "@/features/quickPlay/settings"
import { purchaseSettings, robuxSettings } from "@/features/robux/settings"
import { serverSettings } from "@/features/servers/settings"
import { assembleSchema, type SettingDef } from "@/platform/settings/declare"
import type { SettingPath } from "@/platform/settings/types"
import { siteSettings } from "@/features/site/settings"
import { gameSpendingSettings, transactionSettings } from "@/features/spending/settings"

/** Every setting, declared next to its features. A setting's path is "group.name". */
export const DEFAULT_SETTINGS = assembleSchema(
	siteSettings,
	robuxSettings,
	privacySettings,
	dislikeSettings,
	hidingSettings,
	quickPlaySettings,
	bookmarkSettings,
	previewSettings,
	createSettings,
	homeSettings,
	messageSettings,
	navigationSettings,
	avatarSettings,
	catalogSettings,
	purchaseSettings,
	itemDetailSettings,
	privatePassSettings,
	assetToolSettings,
	itemFactSettings,
	hiddenItemSettings,
	gameSettings,
	gameSpendingSettings,
	serverSettings,
	privateGameSettings,
	transactionSettings,
	groupSettings,
	groupHiddenGameSettings,
	inventorySettings,
	profileSettings,
	profileHiddenGameSettings,
	bannedProfileSettings,
	activitySettings,
)

const DEFS = new Map<string, SettingDef>(
	Object.entries(DEFAULT_SETTINGS).flatMap(([group, defs]) =>
		Object.entries<SettingDef>(defs).map(([name, def]): [string, SettingDef] => [
			`${group}.${name}`,
			def,
		]),
	),
)

export const getSettingDef = (path: string): SettingDef | undefined => DEFS.get(path)

/** For a path only known at runtime, such as one read from markup or storage. */
export const isSettingPath = (path: string): path is SettingPath => DEFS.has(path)

export const SETTING_PATHS = [...DEFS.keys()].filter(isSettingPath)
