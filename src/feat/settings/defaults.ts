import { activitySettings } from "@/feat/activity/settings"
import { assetToolSettings, previewSettings } from "@/feat/assetTools/settings"
import { avatarSettings } from "@/feat/avatar/settings"
import { bookmarkSettings } from "@/feat/bookmarks/settings"
import { catalogSettings } from "@/feat/catalog/settings"
import { createSettings } from "@/feat/create/settings"
import { dislikeSettings, gameSettings } from "@/feat/game/settings"
import { groupSettings } from "@/feat/groups/settings"
import { groupHiddenGameSettings, profileHiddenGameSettings } from "@/feat/hiddenGames/settings"
import { bannedProfileSettings, hiddenItemSettings } from "@/feat/hiddenPages/settings"
import { homeSettings } from "@/feat/home/settings"
import { inventorySettings } from "@/feat/inventory/settings"
import { itemDetailSettings } from "@/feat/itemDetails/settings"
import { itemFactSettings } from "@/feat/itemFacts/settings"
import { messageSettings } from "@/feat/messages/settings"
import { privacySettings } from "@/feat/privacy/settings"
import { privateGameSettings, privatePassSettings } from "@/feat/privateGames/settings"
import { profileSettings } from "@/feat/profile/settings"
import { quickPlaySettings } from "@/feat/quickPlay/settings"
import { purchaseSettings, robuxSettings } from "@/feat/robux/settings"
import { serverSettings } from "@/feat/servers/settings"
import { assembleSchema, type SettingDef } from "@/feat/settings/declare"
import type { SettingPath } from "@/feat/settings/types"
import { navigationSettings, siteSettings } from "@/feat/siteSettings"
import { gameSpendingSettings, transactionSettings } from "@/feat/spending/settings"

/** Every setting, declared next to its features; a setting's path is "group.name". */
export const DEFAULT_SETTINGS = assembleSchema(
	siteSettings,
	robuxSettings,
	privacySettings,
	dislikeSettings,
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
		Object.entries(defs).map(([name, def]): [string, SettingDef] => [`${group}.${name}`, def]),
	),
)

export const getSettingDef = (path: string): SettingDef | undefined => DEFS.get(path)

export const SETTING_PATHS = [...DEFS.keys()] as SettingPath[]
