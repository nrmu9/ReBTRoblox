import { privateServerCreatedFunctions } from "@/pageWorld/privateServerCreated"
import { serversFunctions } from "@/pageWorld/servers"
import type { Disjoint } from "@/pageWorld/mergeTables"

// A page group can't import code that inject.js already has, so the name check is type-only here.
export const functions: Disjoint<[typeof serversFunctions, typeof privateServerCreatedFunctions], true> = {
	...serversFunctions,
	...privateServerCreatedFunctions,
}
