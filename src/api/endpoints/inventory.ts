import { isRecord } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

// A 200 can still say no, in its answer; such an answer fails the parse.
const accepted = (json: unknown): true | null =>
	isRecord(json) &&
	(json["isValid"] === false || (Array.isArray(json["errors"]) && json["errors"].length > 0))
		? null
		: true

export type CollectionItemType = "asset" | "bundle"

export const inventory = {
	/** What the Creator Store's own Delete from Inventory calls. */
	deleteAsset: defineEndpoint({
		method: "DELETE",
		write: true,
		what: "delete an item from your inventory",
		url: (p: { assetId: number }) => `https://inventory.roblox.com/v2/inventory/asset/${p.assetId}`,
		parse: accepted,
	}),

	deleteBadge: defineEndpoint({
		method: "DELETE",
		write: true,
		what: "delete a badge",
		url: (p: { badgeId: number }) => `https://badges.roblox.com/v1/user/badges/${p.badgeId}`,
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
