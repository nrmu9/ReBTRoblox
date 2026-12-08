import { arrayOf, looseId, type Reader } from "@/api/check"
import { isId } from "@/platform/pageInput"

// Roblox's ids are all numbers, and easy to swap. Branded, passing one kind for another is a type error.

export type UniverseId = number & { readonly __brand: "UniverseId" }
/** Places are assets too, so a PlaceId passes as an AssetId. */
export type AssetId = number & { readonly __asset: true }
export type PlaceId = AssetId & { readonly __brand: "PlaceId" }
export type UserId = number & { readonly __brand: "UserId" }
export type BundleId = number & { readonly __brand: "BundleId" }
export type GroupId = number & { readonly __brand: "GroupId" }
export type BadgeId = number & { readonly __brand: "BadgeId" }
export type GamePassId = number & { readonly __brand: "GamePassId" }

type BrandedId = UniverseId | PlaceId | UserId | AssetId | BundleId | GroupId | BadgeId | GamePassId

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
export const toAssetId = brand<AssetId>
export const toBundleId = brand<BundleId>
export const toGroupId = brand<GroupId>
export const toBadgeId = brand<BadgeId>
export const toGamePassId = brand<GamePassId>

export const asUniverseId = reader<UniverseId>()
export const asPlaceId = reader<PlaceId>()
export const asUserId = reader<UserId>()
export const asAssetId = reader<AssetId>()
export const asBundleId = reader<BundleId>()
export const asGroupId = reader<GroupId>()
export const asBadgeId = reader<BadgeId>()
export const asGamePassId = reader<GamePassId>()

/** Sent as a number or as a string of digits. */
export const looseUniverseId = looseReader<UniverseId>()
export const looseUserId = looseReader<UserId>()
export const looseAssetId = looseReader<AssetId>()

const guard =
	<T extends BrandedId>() =>
	(value: unknown): value is T =>
		isId(value)

export const isUserId = guard<UserId>()
export const isAssetId = guard<AssetId>()
export const isGroupId = guard<GroupId>()

export const asUserIds: Reader<UserId[]> = (value) => arrayOf(value, asUserId)
export const asBadgeIds: Reader<BadgeId[]> = (value) => arrayOf(value, asBadgeId)
