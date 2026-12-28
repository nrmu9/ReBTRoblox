import {
	arrayOf,
	asId,
	bool,
	creatorType,
	isId,
	list,
	listOf,
	num,
	oneOf,
	opt,
	readPage,
	shape,
	str,
	type Read,
	type Reader,
} from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { CreatorType } from "@/api/enums"
import { asAssetId, asBundleId, type AssetId, type BundleId, type UserId } from "@/api/ids"

const CATALOG = "https://catalog.roblox.com"

const CATALOG_ITEM_TYPES = ["Asset", "Bundle"] as const

export type CatalogItemType = (typeof CATALOG_ITEM_TYPES)[number]

const readBundledItem = shape({
	id: asId,
	name: opt(str, ""),
	/** Such as "Asset" or "UserOutfit". */
	type: opt(str, ""),
})

/** The catalog's details of an asset or a bundle, as the item, search and batch endpoints send them. */
export const readCatalogItem = shape({
	id: asId,
	itemType: opt(oneOf(CATALOG_ITEM_TYPES), null),
	/** The asset type id. Absent for a bundle. */
	assetType: opt(asId, null),
	name: opt(str, ""),
	creatorType: opt(creatorType, null),
	creatorTargetId: opt(asId, null),
	creatorName: opt(str, ""),
	creatorHasVerifiedBadge: opt(bool, false),
	price: opt(num, null),
	lowestPrice: opt(num, null),
	lowestResalePrice: opt(num, null),
	hasResellers: opt(bool, false),
	isOffSale: opt(bool, false),
	/** Such as "Free" or "Off Sale". */
	priceStatus: opt(str),
	/** ISO date. */
	offSaleDeadline: opt(str, null),
	/** Such as "Limited" or "Collectible". */
	itemRestrictions: opt(list(str), []),
	bundledItems: opt(list(readBundledItem), []),
	/** Whether the signed in user owns it. */
	owned: opt(bool, false),
})

export type CatalogItem = Read<typeof readCatalogItem>

const readBundle = shape({
	id: asBundleId,
	name: opt(str, ""),
	/** Such as "BodyParts" or "AvatarAnimations". */
	bundleType: opt(str, null),
	items: list(readBundledItem),
})

export type BundleDetails = Read<typeof readBundle>

/** A bundle as Roblox's bundle lists have it. */
const readBundleEntry = shape({ id: asBundleId, name: str })

/** The toolbox names a creator by a path such as "user/156". */
const toolboxCreator: Reader<{ type: CreatorType; id: number }> = (value) => {
	const id = typeof value === "string" ? Number(/\/(\d+)/.exec(value)?.[1]) : Number.NaN
	return typeof value === "string" && isId(id)
		? { type: value.includes("user/") ? CreatorType.User : CreatorType.Group, id }
		: null
}

/** A Creator Store favorite. */
const readStoreFavorite = shape({
	asset: shape({ id: asAssetId, name: opt(str, "") }),
	creator: shape({ creator: toolboxCreator, name: opt(str, "") }),
})

export const catalog = {
	/** At most BATCH.catalogItems at once. */
	itemDetails: defineEndpoint({
		method: "POST",
		write: false,
		url: () => `${CATALOG}/v1/catalog/items/details`,
		body: (p: { items: readonly { itemType: CatalogItemType; id: number }[] }) => ({ items: p.items }),
		parse: (json) => listOf(json, "data", readCatalogItem),
	}),

	item: defineEndpoint({
		url: (p: { itemType: CatalogItemType; id: number }) => `${CATALOG}/v1/catalog/items/${p.id}/details`,
		query: (p) => ({ itemType: p.itemType }),
		parse: readCatalogItem,
	}),

	/** The exact count, which the item page rounds. */
	favoriteCount: defineEndpoint({
		url: (p: { kind: "assets" | "bundles"; id: number }) =>
			`${CATALOG}/v1/favorites/${p.kind}/${p.id}/count`,
		parse: (json) => (typeof json === "number" ? json : null),
	}),

	bundle: defineEndpoint({
		url: (p: { bundleId: BundleId }) => `${CATALOG}/v1/bundles/${p.bundleId}/details`,
		parse: readBundle,
	}),

	bundles: defineEndpoint({
		url: () => `${CATALOG}/v1/bundles/details`,
		query: (p: { bundleIds: readonly BundleId[] }) => ({ bundleIds: p.bundleIds }),
		parse: (json) => arrayOf(json, readBundle),
	}),

	bundlesWith: defineEndpoint({
		url: (p: { assetId: AssetId; limit: number }) => `${CATALOG}/v1/assets/${p.assetId}/bundles`,
		query: (p) => ({ limit: p.limit }),
		parse: (json) => readPage(json, readBundleEntry),
	}),

	userBundles: defineEndpoint({
		url: (p: { userId: UserId; limit: number; cursor: string }) =>
			`${CATALOG}/v1/users/${p.userId}/bundles`,
		query: (p) => ({ sortOrder: "Desc", limit: p.limit, cursor: p.cursor }),
		parse: (json) => readPage(json, readBundleEntry),
	}),

	userBundlesOfType: defineEndpoint({
		url: (p: { userId: UserId; bundleType: number; limit: number; cursor?: string }) =>
			`${CATALOG}/v1/users/${p.userId}/bundles/${p.bundleType}`,
		query: (p) => ({ sortOrder: "Desc", limit: p.limit, cursor: p.cursor ?? "" }),
		parse: (json) => readPage(json, readBundleEntry),
	}),

	favorites: defineEndpoint({
		url: (p: { userId: UserId; assetType: number; limit: number; cursor?: string }) =>
			`${CATALOG}/v1/favorites/users/${p.userId}/favorites/${p.assetType}/assets`,
		query: (p) => ({ limit: p.limit, cursor: p.cursor }),
		parse: (json) => readPage(json, readCatalogItem),
	}),

	/** Only the signed in user's own. Anyone else's answer 403. */
	favoriteBundles: defineEndpoint({
		url: (p: { userId: UserId; bundleType: number; limit: number; cursor?: string }) =>
			`${CATALOG}/v1/favorites/users/${p.userId}/favorites/${p.bundleType}/bundles`,
		query: (p) => ({ limit: p.limit, cursor: p.cursor ?? "" }),
		parse: (json) => readPage(json, readBundleEntry, { items: "favorites", next: "nextCursor" }),
	}),

	/** Creator Store favorites. */
	storeFavorites: defineEndpoint({
		url: (p: { userId: UserId; assetType: number; limit: number; cursor: string }) =>
			`https://apis.roblox.com/toolbox-service/v1/favorites/user/${p.userId}/${p.assetType}`,
		query: (p) => ({ limit: p.limit, cursor: p.cursor }),
		parse: (json) => readPage(json, readStoreFavorite),
	}),

	search: defineEndpoint({
		url: () => `${CATALOG}/v2/search/items/details`,
		query: (p: { keyword: string; limit: number }) => ({ Keyword: p.keyword, Limit: p.limit }),
		parse: (json) => listOf(json, "data", readCatalogItem),
	}),
}
