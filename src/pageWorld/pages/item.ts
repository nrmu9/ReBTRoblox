import { balanceRequestsFunctions } from "@/pageWorld/balanceRequests"
import { buyButtonFunctions } from "@/pageWorld/buyButton"
import { itemDetailsFunctions } from "@/pageWorld/itemDetails"
import type { Disjoint } from "@/pageWorld/mergeTables"

// A page group can't import code that inject.js already has, so the name check is type-only here.
export const functions: Disjoint<
	[typeof balanceRequestsFunctions, typeof buyButtonFunctions, typeof itemDetailsFunctions],
	true
> = {
	...balanceRequestsFunctions,
	...buyButtonFunctions,
	...itemDetailsFunctions,
}
