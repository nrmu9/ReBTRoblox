// The table's type is what lets injectScript.call check each name and its arguments.

import { accurateContinueFunctions } from "@/pageWorld/accurateContinue"
import { avatarFunctions } from "@/pageWorld/avatar"
import { catalogFunctions } from "@/pageWorld/catalog"
import { commonFunctions } from "@/pageWorld/common"
import { createFunctions } from "@/pageWorld/create"
import { gameDetailsFunctions } from "@/pageWorld/gameDetails"
import { homeFunctions } from "@/pageWorld/home"
import { navigationFunctions } from "@/pageWorld/navigation"
import { purchaseFunctions } from "@/pageWorld/purchase"
import { robuxFunctions } from "@/pageWorld/robux"
import { bookmarksFunctions } from "@/pageWorld/bookmarks"
import { quickPlayFunctions } from "@/pageWorld/quickPlay"
import { pinnedFriendsFunctions } from "@/pageWorld/pinnedFriends"
import { avatarSearchFunctions } from "@/pageWorld/avatarSearch"
import { thumbnailsFunctions } from "@/pageWorld/thumbnails"
import { hidingFunctions } from "@/pageWorld/hiding"
import { mergeTables, type Disjoint } from "@/pageWorld/mergeTables"
import type { functions as communitiesFunctions } from "@/pageWorld/pages/communities"
import type { functions as gameFunctions } from "@/pageWorld/pages/game"
import type { functions as inventoryFunctions } from "@/pageWorld/pages/inventory"
import type { functions as peopleFunctions } from "@/pageWorld/pages/people"

export type InjectedTable = Record<string, (...args: never[]) => unknown>

/** What every page's inject.js has. src/pageWorld/pages/<group>.ts adds its pages' own. */
const coreFunctions = mergeTables(
	avatarFunctions,
	catalogFunctions,
	commonFunctions,
	navigationFunctions,
	homeFunctions,
	accurateContinueFunctions,
	createFunctions,
	gameDetailsFunctions,
	robuxFunctions,
	purchaseFunctions,
	bookmarksFunctions,
	quickPlayFunctions,
	pinnedFriendsFunctions,
	avatarSearchFunctions,
	thumbnailsFunctions,
	hidingFunctions,
)

// inject.js skips a page group's name that it already has.
export type InjectedFunctions = Disjoint<
	[
		typeof coreFunctions,
		typeof communitiesFunctions,
		typeof gameFunctions,
		typeof inventoryFunctions,
		typeof peopleFunctions,
	],
	true
>

export const injectedFunctions: InjectedTable = { ...coreFunctions }
