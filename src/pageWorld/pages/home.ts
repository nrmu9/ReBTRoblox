import { accurateContinueFunctions } from "@/pageWorld/accurateContinue"
import { bookmarksFunctions } from "@/pageWorld/bookmarks"
import type { Disjoint } from "@/pageWorld/mergeTables"

// A page group can't import code that inject.js already has, so the name check is type-only here.
export const functions: Disjoint<[typeof accurateContinueFunctions, typeof bookmarksFunctions], true> = {
	...accurateContinueFunctions,
	...bookmarksFunctions,
}
