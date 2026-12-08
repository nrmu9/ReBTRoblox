import { asId, bool, num, opt, shape } from "@/api/check"
import { firstOf, ids, pageEvent, text } from "@/platform/pageEvents"
import { isId } from "@/platform/pageInput"

const readVector = shape({ X: num, Y: num, Z: num })

const readWorn = shape({
	id: asId,
	name: text(),
	assetTypeId: asId,
	assetTypeName: text(),
	meta: opt(shape({ position: readVector, rotation: readVector, scale: readVector, version: num }), null),
})

const wornList = { map: (value: unknown) => firstOf(100, readWorn)(value) ?? [] }

export const updateBodyColorsEvent = pageEvent("updateBodyColors")
export const adjustOpenEvent = pageEvent("adjustOpen", wornList)
export const adjustWornEvent = pageEvent("adjustWorn", wornList)
export const adjustResultEvent = pageEvent("adjustResult", asId, bool)
export const avatarSearchWornEvent = pageEvent("avatarSearchWorn", ids)
export const avatarSearchClickFailedEvent = pageEvent("avatarSearchClickFailed", {
	map: (value) => (isId(value) ? value : null),
})
