import { asId, bool, isRecord, opt, readPage, shape, str } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { asAssetId, asPlaceId, type AssetId, asUniverseId, type BadgeId, type UserId } from "@/api/ids"

const INVENTORY = "https://inventory.roblox.com"

/** Roblox uses 0 for an asset and names the other types. */
export type OwnedItemType = "Asset" | "Bundle" | "GamePass" | 0

// A 200 can still carry a refusal in its body. Such an answer fails the parse.
const accepted = (json: unknown): true | null =>
	isRecord(json) &&
	(json["isValid"] === false || (Array.isArray(json["errors"]) && json["errors"].length > 0))
		? null
		: true

export type CollectionItemType = "asset" | "bundle"

/** A place the user made. Any place of its experience, not only the root. */
const readCreatedPlace = shape({ placeId: asPlaceId, universeId: asUniverseId, name: opt(str, "") })

const readOwnedAsset = shape({ assetId: asAssetId })

/** One copy of an asset. Each copy has its own userAssetId. */
const readAssetCopy = shape({ userAssetId: asId, assetId: opt(asAssetId, null), name: opt(str, "") })

export const inventory = {
	canView: defineEndpoint({
		url: (p: { userId: UserId }) => `${INVENTORY}/v1/users/${p.userId}/can-view-inventory`,
		parse: (json) => (isRecord(json) ? bool(json["canView"]) : null),
	}),

	isOwned: defineEndpoint({
		url: (p: { userId: UserId; itemType: OwnedItemType; id: number }) =>
			`${INVENTORY}/v1/users/${p.userId}/items/${p.itemType}/${p.id}/is-owned`,
		parse: bool,
	}),

	createdPlaces: defineEndpoint({
		url: (p: { userId: UserId; cursor?: string }) => `${INVENTORY}/v1/users/${p.userId}/places/inventory`,
		query: (p) => ({ placesTab: "Created", itemsPerPage: 100, cursor: p.cursor || null }),
		parse: (json) => readPage(json, readCreatedPlace),
	}),

	/** Asset types go by name, such as "Hat". */
	assets: defineEndpoint({
		url: (p: { userId: UserId; assetTypes: readonly string[]; limit: number; cursor: string }) =>
			`${INVENTORY}/v2/users/${p.userId}/inventory`,
		query: (p) => ({
			assetTypes: p.assetTypes.join(","),
			sortOrder: "Desc",
			limit: p.limit,
			cursor: p.cursor,
		}),
		parse: (json) => readPage(json, readOwnedAsset),
	}),

	ofType: defineEndpoint({
		url: (p: { userId: UserId; assetTypeId: number; limit: number; cursor?: string }) =>
			`${INVENTORY}/v2/users/${p.userId}/inventory/${p.assetTypeId}`,
		query: (p) => ({ limit: p.limit, cursor: p.cursor ?? "", sortOrder: "Desc" }),
		parse: (json) => readPage(json, readAssetCopy),
	}),

	/** What the Creator Store's own Delete from Inventory calls. */
	deleteAsset: defineEndpoint({
		method: "DELETE",
		write: true,
		what: "delete an item from your inventory",
		url: (p: { assetId: AssetId }) => `https://inventory.roblox.com/v2/inventory/asset/${p.assetId}`,
		parse: accepted,
	}),

	deleteBadge: defineEndpoint({
		method: "DELETE",
		write: true,
		what: "delete a badge",
		url: (p: { badgeId: BadgeId }) => `https://badges.roblox.com/v1/user/badges/${p.badgeId}`,
		parse: accepted,
	}),

	addToCollection: defineEndpoint({
		method: "POST",
		write: true,
		what: "add an item to your profile's collection",
		url: (p: { itemType: CollectionItemType; id: number }) =>
			`https://inventory.roblox.com/v1/collections/items/${p.itemType}/${p.id}`,
		parse: accepted,
	}),

	removeFromCollection: defineEndpoint({
		method: "DELETE",
		write: true,
		what: "take an item off your profile's collection",
		url: (p: { itemType: CollectionItemType; id: number }) =>
			`https://inventory.roblox.com/v1/collections/items/${p.itemType}/${p.id}`,
		parse: accepted,
	}),
}
