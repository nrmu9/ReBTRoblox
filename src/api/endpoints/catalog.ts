import { arrayOf, asRecord, isId, isRecord, listOf, readPage, withId, type WithId } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const CATALOG = "https://catalog.roblox.com"

export type CatalogItemType = "Asset" | "Bundle"

/** Kept as Roblox sent it, once it has an id; features read the fields they need. */
export type CatalogItem = WithId

/** A bundle's details with its items list, kept as Roblox sent them. */
export type BundleDetails = WithId & { items: unknown[] }

const readBundle = (json: unknown): BundleDetails | null =>
	isRecord(json) && isId(json["id"]) && Array.isArray(json["items"]) ? (json as BundleDetails) : null

export const catalog = {
	/** At most BATCH.catalogItems at once; read-only despite the POST. */
	itemDetails: defineEndpoint({
		method: "POST",
		write: false,
		url: () => `${CATALOG}/v1/catalog/items/details`,
		body: (p: { items: readonly { itemType: CatalogItemType; id: number }[] }) => ({ items: p.items }),
		parse: (json) => listOf(json, "data", withId()),
	}),

	/** One item's details, as its own page asks for them. */
	item: defineEndpoint({
		url: (p: { itemType: CatalogItemType; id: number }) => `${CATALOG}/v1/catalog/items/${p.id}/details`,
		query: (p) => ({ itemType: p.itemType }),
		parse: withId(),
	}),

	/** The exact number of favorites, which the item page rounds. */
	favoriteCount: defineEndpoint({
		url: (p: { kind: "assets" | "bundles"; id: number }) =>
			`${CATALOG}/v1/favorites/${p.kind}/${p.id}/count`,
		parse: (json) => (typeof json === "number" ? json : null),
	}),

	bundle: defineEndpoint({
		url: (p: { bundleId: number }) => `${CATALOG}/v1/bundles/${p.bundleId}/details`,
		parse: readBundle,
	}),

	/** Several bundles' details, each id its own bundleIds key. */
	bundles: defineEndpoint({
		url: () => `${CATALOG}/v1/bundles/details`,
		query: (p: { bundleIds: readonly number[] }) => ({ bundleIds: p.bundleIds }),
		parse: (json) => arrayOf(json, readBundle),
	}),

	/** The bundles an asset is part of. */
	bundlesWith: defineEndpoint({
		url: (p: { assetId: number; limit: number }) => `${CATALOG}/v1/assets/${p.assetId}/bundles`,
		query: (p) => ({ limit: p.limit }),
		parse: (json) => readPage(json, withId()),
	}),

	/** A page of the bundles someone owns; the cursor is always sent, empty at first. */
	userBundles: defineEndpoint({
		url: (p: { userId: number; limit: number; cursor: string }) =>
			`${CATALOG}/v1/users/${p.userId}/bundles`,
		query: (p) => ({ sortOrder: "Desc", limit: p.limit, cursor: p.cursor }),
		parse: (json) => readPage(json, withId()),
	}),

	/** A page of the bundles of one type someone owns, such as heads; newest first. */
	userBundlesOfType: defineEndpoint({
		url: (p: { userId: number; bundleType: number; limit: number; cursor?: string }) =>
			`${CATALOG}/v1/users/${p.userId}/bundles/${p.bundleType}`,
		query: (p) => ({ sortOrder: "Desc", limit: p.limit, cursor: p.cursor ?? "" }),
		parse: (json) => readPage(json, withId()),
	}),

	/** A page of someone's favorite catalog items of one type; an empty cursor is still sent if given. */
	favorites: defineEndpoint({
		url: (p: { userId: number; assetType: number; limit: number; cursor?: string }) =>
			`${CATALOG}/v1/favorites/users/${p.userId}/favorites/${p.assetType}/assets`,
		query: (p) => ({ limit: p.limit, cursor: p.cursor }),
		parse: (json) => readPage(json, withId()),
	}),

	/** A page of someone's favorite bundles of one type. */
	favoriteBundles: defineEndpoint({
		url: (p: { userId: number; bundleType: number; limit: number; cursor?: string }) =>
			`${CATALOG}/v1/favorites/users/${p.userId}/favorites/${p.bundleType}/bundles`,
		query: (p) => ({ limit: p.limit, cursor: p.cursor ?? "" }),
		parse: (json) => readPage(json, withId()),
	}),

	/** Their Creator Store favorites of one type; each item holds its asset under `asset`. */
	storeFavorites: defineEndpoint({
		url: (p: { userId: number; assetType: number; limit: number; cursor: string }) =>
			`https://apis.roblox.com/toolbox-service/v1/favorites/user/${p.userId}/${p.assetType}`,
		query: (p) => ({ limit: p.limit, cursor: p.cursor }),
		parse: (json) => readPage(json, asRecord),
	}),

	/** The marketplace search, by keyword. */
	search: defineEndpoint({
		url: () => `${CATALOG}/v2/search/items/details`,
		query: (p: { keyword: string; limit: number }) => ({ Keyword: p.keyword, Limit: p.limit }),
		parse: (json) => listOf(json, "data", withId()),
	}),
}
