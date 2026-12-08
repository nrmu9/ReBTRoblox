import { looseId, type Reader } from "@/api/check"
import { isId } from "@/platform/pageInput"

// A universe id and a place id are both numbers, and easy to swap. Branded, passing one for the other is a type error.

export type UniverseId = number & { readonly __brand: "UniverseId" }
export type PlaceId = number & { readonly __brand: "PlaceId" }

type BrandedId = UniverseId | PlaceId

/** Types a number as the id it is known to be. Checks nothing. */
const brand = <T extends BrandedId>(id: number): T => id as T

const reader =
	<T extends BrandedId>(): Reader<T> =>
	(value) =>
		isId(value) ? brand<T>(value) : null

const looseReader =
	<T extends BrandedId>(): Reader<T> =>
	(value) => {
		const id = looseId(value)
		return id === null ? null : brand<T>(id)
	}

export const toUniverseId = brand<UniverseId>
export const toPlaceId = brand<PlaceId>

export const asUniverseId = reader<UniverseId>()
export const asPlaceId = reader<PlaceId>()

/** Sent as a number or as a string of digits. */
export const looseUniverseId = looseReader<UniverseId>()
