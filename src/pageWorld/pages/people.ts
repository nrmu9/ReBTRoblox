// src/entries/inject.ts reads these names. It runs a group once both are loaded, in either order.
import { friendsOrderFunctions } from "@/pageWorld/friendsOrder"
import { profileFunctions } from "@/pageWorld/profile"
import type { Disjoint } from "@/pageWorld/mergeTables"

// A page group can't import code that inject.js already has, so the name check is type-only here.
export const functions: Disjoint<[typeof profileFunctions, typeof friendsOrderFunctions], true> = {
	...profileFunctions,
	...friendsOrderFunctions,
}
