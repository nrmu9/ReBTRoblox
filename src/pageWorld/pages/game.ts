import { privateServerCreatedFunctions } from "@/pageWorld/privateServerCreated"
import { serversFunctions } from "@/pageWorld/servers"
import { mergeTables } from "@/pageWorld/mergeTables"

export const functions = mergeTables(serversFunctions, privateServerCreatedFunctions)
