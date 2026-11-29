// The table's type is what lets injectScript.call check each name and its arguments.

import { accurateContinueFunctions } from "@/entries/inject/accurateContinue"
import { avatarFunctions } from "@/entries/inject/avatar"
import { catalogFunctions } from "@/entries/inject/catalog"
import { commonFunctions } from "@/entries/inject/common"
import { createFunctions } from "@/entries/inject/create"
import { gameDetailsFunctions } from "@/entries/inject/gameDetails"
import { groupsFunctions } from "@/entries/inject/groups"
import { homeFunctions } from "@/entries/inject/home"
import { navigationFunctions } from "@/entries/inject/navigation"
import { profileFunctions } from "@/entries/inject/profile"
import { purchaseFunctions } from "@/entries/inject/purchase"
import { robuxFunctions } from "@/entries/inject/robux"
import { serversFunctions } from "@/entries/inject/servers"
import { bookmarksFunctions } from "@/entries/inject/bookmarks"
import { quickPlayFunctions } from "@/entries/inject/quickPlay"
import { pinnedFriendsFunctions } from "@/entries/inject/pinnedFriends"
import { privateServerCreatedFunctions } from "@/entries/inject/privateServerCreated"
import { avatarSearchFunctions } from "@/entries/inject/avatarSearch"

export type InjectedTable = Record<string, (...args: any[]) => unknown>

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
}

export type InjectedFunctions = typeof injectedFunctions
