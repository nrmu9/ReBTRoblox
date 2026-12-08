import { arrayOf, looseId, type Reader } from "@/api/check"
import { isId } from "@/platform/pageInput"

// Roblox's ids are all numbers, and easy to swap. Branded, passing one kind for another is a type error.

export type UniverseId = number & { readonly __brand: "UniverseId" }
export type PlaceId = number & { readonly __brand: "PlaceId" }
export type UserId = number & { readonly __brand: "UserId" }

type BrandedId = UniverseId | PlaceId | UserId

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
export const toUserId = brand<UserId>

export const asUniverseId = reader<UniverseId>()
export const asPlaceId = reader<PlaceId>()
export const asUserId = reader<UserId>()

/** Sent as a number or as a string of digits. */
export const looseUniverseId = looseReader<UniverseId>()
export const looseUserId = looseReader<UserId>()

const guard =
	<T extends BrandedId>() =>
	(value: unknown): value is T =>
		isId(value)

export const isUserId = guard<UserId>()

export const asUserIds: Reader<UserId[]> = (value) => arrayOf(value, asUserId)
