import { friendsOrderFunctions } from "@/pageWorld/friendsOrder"
import { profileFunctions } from "@/pageWorld/profile"
import { mergeTables } from "@/pageWorld/mergeTables"

export const functions = mergeTables(profileFunctions, friendsOrderFunctions)
