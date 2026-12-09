import { avatarFunctions } from "@/pageWorld/avatar"
import { avatarSearchFunctions } from "@/pageWorld/avatarSearch"
import type { Disjoint } from "@/pageWorld/mergeTables"

// A page group can't import code that inject.js already has, so the name check is type-only here.
export const functions: Disjoint<[typeof avatarFunctions, typeof avatarSearchFunctions], true> = {
	...avatarFunctions,
	...avatarSearchFunctions,
}
