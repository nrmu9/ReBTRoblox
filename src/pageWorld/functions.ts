// The table's type is what lets injectScript.call check each name and its arguments.

import { accessoryLimitsFunctions } from "@/pageWorld/accessoryLimits"
import { catalogFunctions } from "@/pageWorld/catalog"
import { commonFunctions } from "@/pageWorld/common"
import { gameDetailsFunctions } from "@/pageWorld/gameDetails"
import { homeFunctions } from "@/pageWorld/home"
import { navigationFunctions } from "@/pageWorld/navigation"
import { purchaseFunctions } from "@/pageWorld/purchase"
import { robuxFunctions } from "@/pageWorld/robux"
import { quickPlayFunctions } from "@/pageWorld/quickPlay"
import { pinnedFriendsFunctions } from "@/pageWorld/pinnedFriends"
import { thumbnailsFunctions } from "@/pageWorld/thumbnails"
import { hidingFunctions } from "@/pageWorld/hiding"
import { mergeTables, type Disjoint } from "@/pageWorld/mergeTables"
import type { functions as avatarPageFunctions } from "@/pageWorld/pages/avatar"
import type { functions as communitiesFunctions } from "@/pageWorld/pages/communities"
import type { functions as createPageFunctions } from "@/pageWorld/pages/create"
import type { functions as gameFunctions } from "@/pageWorld/pages/game"
import type { functions as homePageFunctions } from "@/pageWorld/pages/home"
import type { functions as inventoryFunctions } from "@/pageWorld/pages/inventory"
import type { functions as itemFunctions } from "@/pageWorld/pages/item"
import type { functions as peopleFunctions } from "@/pageWorld/pages/people"

export type InjectedTable = Record<string, (...args: never[]) => unknown>

/** What every page's inject.js has. src/pageWorld/pages/<group>.ts adds its pages' own. */
const coreFunctions = mergeTables(
	accessoryLimitsFunctions,
	catalogFunctions,
	commonFunctions,
	navigationFunctions,
	homeFunctions,
	gameDetailsFunctions,
	robuxFunctions,
	purchaseFunctions,
	quickPlayFunctions,
	pinnedFriendsFunctions,
	thumbnailsFunctions,
	hidingFunctions,
)

// inject.js skips a page group's name that it already has.
export type InjectedFunctions = Disjoint<
	[
		typeof coreFunctions,
		typeof avatarPageFunctions,
		typeof communitiesFunctions,
		typeof createPageFunctions,
		typeof gameFunctions,
		typeof homePageFunctions,
		typeof inventoryFunctions,
		typeof itemFunctions,
		typeof peopleFunctions,
	],
	true
>

export const injectedFunctions: InjectedTable = { ...coreFunctions }
