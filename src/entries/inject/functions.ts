// Everything the content script can run in the page world, by name, through
// injectScript.call. Its type is what lets that call check each name and the
// arguments it takes.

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
import { robuxFunctions } from "@/entries/inject/robux"
import { serversFunctions } from "@/entries/inject/servers"

/** What each module's table of page world functions has to be. */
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
}

export type InjectedFunctions = typeof injectedFunctions
