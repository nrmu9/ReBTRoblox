import { privateServerCreatedFunctions } from "@/pageWorld/privateServerCreated"
import { serversFunctions } from "@/pageWorld/servers"

export const functions = { ...serversFunctions, ...privateServerCreatedFunctions }
