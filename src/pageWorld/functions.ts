// The table's type is what lets injectScript.call check each name and its arguments.

import { accurateContinueFunctions } from "@/pageWorld/accurateContinue"
import { avatarFunctions } from "@/pageWorld/avatar"
import { catalogFunctions } from "@/pageWorld/catalog"
import { commonFunctions } from "@/pageWorld/common"
import { createFunctions } from "@/pageWorld/create"
import { gameDetailsFunctions } from "@/pageWorld/gameDetails"
import { groupsFunctions } from "@/pageWorld/groups"
import { homeFunctions } from "@/pageWorld/home"
import { navigationFunctions } from "@/pageWorld/navigation"
import { profileFunctions } from "@/pageWorld/profile"
import { purchaseFunctions } from "@/pageWorld/purchase"
import { robuxFunctions } from "@/pageWorld/robux"
import { serversFunctions } from "@/pageWorld/servers"
import { bookmarksFunctions } from "@/pageWorld/bookmarks"
import { quickPlayFunctions } from "@/pageWorld/quickPlay"
import { pinnedFriendsFunctions } from "@/pageWorld/pinnedFriends"
import { privateServerCreatedFunctions } from "@/pageWorld/privateServerCreated"
import { avatarSearchFunctions } from "@/pageWorld/avatarSearch"
import { creatorHubPasskeyFunctions } from "@/pageWorld/creatorHubPasskeys"

export type InjectedTable = Record<string, (...args: never[]) => unknown>

export const injectedFunctions = {
	...avatarFunctions,
	...catalogFunctions,
	...commonFunctions,
	...navigationFunctions,
	...homeFunctions,
	...accurateContinueFunctions,
	...createFunctions,
	...serversFunctions,
	...gameDetailsFunctions,
	...groupsFunctions,
	...profileFunctions,
	...robuxFunctions,
	...purchaseFunctions,
	...bookmarksFunctions,
	...quickPlayFunctions,
	...pinnedFriendsFunctions,
	...privateServerCreatedFunctions,
	...avatarSearchFunctions,
	...creatorHubPasskeyFunctions,
}

export type InjectedFunctions = typeof injectedFunctions
