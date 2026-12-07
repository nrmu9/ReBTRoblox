import { activitySettingsText } from "@/features/activity/settingsText"
import { assetToolSettingsText, previewSettingsText } from "@/features/assetTools/settingsText"
import { avatarSettingsText } from "@/features/avatar/settingsText"
import { bookmarkSettingsText } from "@/features/bookmarks/settingsText"
import { catalogSettingsText } from "@/features/catalog/settingsText"
import { createSettingsText } from "@/features/create/settingsText"
import { dislikeSettingsText, gameSettingsText } from "@/features/game/settingsText"
import { groupSettingsText } from "@/features/groups/settingsText"
import { hidingSettingsText } from "@/features/hiding/settingsText"
import {
	groupHiddenGameSettingsText,
	profileHiddenGameSettingsText,
} from "@/features/hiddenGames/settingsText"
import { bannedProfileSettingsText, hiddenItemSettingsText } from "@/features/hiddenPages/settingsText"
import { homeSettingsText } from "@/features/home/settingsText"
import { inventorySettingsText } from "@/features/inventory/settingsText"
import { itemDetailSettingsText } from "@/features/itemDetails/settingsText"
import { itemFactSettingsText } from "@/features/itemFacts/settingsText"
import { messageSettingsText } from "@/features/messages/settingsText"
import { navigationSettingsText } from "@/features/navigation/settingsText"
import { privacySettingsText } from "@/features/privacy/settingsText"
import { privateGameSettingsText, privatePassSettingsText } from "@/features/privateGames/settingsText"
import { profileSettingsText } from "@/features/profile/settingsText"
import { quickPlaySettingsText } from "@/features/quickPlay/settingsText"
import { purchaseSettingsText, robuxSettingsText } from "@/features/robux/settingsText"
import { serverSettingsText } from "@/features/servers/settingsText"
import { siteSettingsText } from "@/features/site/settingsText"
import { gameSpendingSettingsText, transactionSettingsText } from "@/features/spending/settingsText"
import type { DEFAULT_SETTINGS } from "@/features/settings"
import type { RowKind, RowMark } from "@/platform/settings/declare"
import type { SettingsTextDecl } from "@/platform/settings/text"

// Only the settings panel imports this, so the text stays in its lazy chunk.

type Defaults = typeof DEFAULT_SETTINGS

type RowPaths = {
	[G in keyof Defaults & string]: {
		[N in keyof Defaults[G] & string]: Defaults[G][N] extends RowMark<RowKind> ? `${G}.${N}` : never
	}[keyof Defaults[G] & string]
}[keyof Defaults & string]

type TextPaths<A> = A extends SettingsTextDecl<infer G, infer T> ? `${G}.${keyof T & string}` : never

type CheckCovered<A> = [Exclude<RowPaths, TextPaths<A>>] extends [never]
	? unknown
	: { readonly "has a row but no text": Exclude<RowPaths, TextPaths<A>> }

/** Fails tsc if a setting with a row has no text here. */
const assembleText = <const A extends readonly SettingsTextDecl[]>(
	...texts: A & CheckCovered<A[number]>
): readonly SettingsTextDecl[] => texts

/** Every row's text, by group and name. */
export const SETTINGS_TEXT = assembleText(
	siteSettingsText,
	robuxSettingsText,
	privacySettingsText,
	dislikeSettingsText,
	hidingSettingsText,
	quickPlaySettingsText,
	bookmarkSettingsText,
	previewSettingsText,
	createSettingsText,
	homeSettingsText,
	messageSettingsText,
	navigationSettingsText,
	avatarSettingsText,
	catalogSettingsText,
	purchaseSettingsText,
	itemDetailSettingsText,
	privatePassSettingsText,
	assetToolSettingsText,
	itemFactSettingsText,
	hiddenItemSettingsText,
	gameSettingsText,
	gameSpendingSettingsText,
	serverSettingsText,
	privateGameSettingsText,
	transactionSettingsText,
	groupSettingsText,
	groupHiddenGameSettingsText,
	inventorySettingsText,
	profileSettingsText,
	profileHiddenGameSettingsText,
	bannedProfileSettingsText,
	activitySettingsText,
)
