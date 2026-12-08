import {
	asCount,
	asId,
	asInt,
	bool,
	isoTime,
	list,
	listOf,
	num,
	opt,
	readPage,
	shape,
	str,
	type Read,
} from "@/api/check"
import { asGamePassId, type GamePassId, type UniverseId } from "@/api/ids"
import { defineEndpoint } from "@/api/endpoint"
import { readEconomyCreator } from "@/api/endpoints/economy"

// Passes, developer products and subscriptions a game sells, plus the Roblox Shop shown beside them.

const APIS = "https://apis.roblox.com"

const readPassInfo = shape({
	/** The pass id. */
	TargetId: asGamePassId,
	Name: opt(str, ""),
	Description: opt(str, ""),
	IsForSale: opt(bool, false),
	PriceInRobux: opt(num, null),
	IconImageAssetId: opt(num, null),
	Creator: opt(readEconomyCreator, null),
	/** ISO date. */
	Created: opt(str, ""),
	Updated: opt(str, ""),
	Sales: opt(asInt, null),
})

export type PassInfo = Read<typeof readPassInfo>

// Passes and products both send a discount's details in either case.
const readDiscountDetail = shape({
	Type: opt(str),
	type: opt(str),
	AmountInRobux: opt(asCount),
	amountInRobux: opt(asCount),
	Percent: opt(num),
	percent: opt(num),
	localizedDiscountAttribution: opt(str, ""),
})

export type DiscountDetail = Read<typeof readDiscountDetail>

const readGamePass = shape({
	id: asGamePassId,
	name: opt(str, ""),
	displayName: opt(str, ""),
	price: opt(asCount, null),
	userBasePriceInRobux: opt(asCount, null),
	priceDiscountDetails: opt(list(readDiscountDetail), []),
	isForSale: opt(bool, false),
	isOwned: opt(bool, false),
	displayIconImageAssetId: opt(asId, null),
})

export type GamePassEntry = Read<typeof readGamePass>

const readDevProduct = shape({
	/** The id Roblox's own product links use. */
	ProductId: asId,
	Name: opt(str, ""),
	PriceInRobux: opt(asCount, null),
	UserBasePriceInRobux: opt(asCount, null),
	PriceDiscountDetails: opt(list(readDiscountDetail), []),
	IsForSale: opt(bool, true),
	IconImageAssetId: opt(asId, null),
	Created: opt(isoTime, 0),
	Updated: opt(isoTime, 0),
})

export type DevProductEntry = Read<typeof readDevProduct>

const readStoreProduct = shape({
	ProductId: asId,
	Name: opt(str, ""),
	displayName: opt(str, ""),
	PriceInRobux: opt(num, null),
	displayIcon: opt(num, null),
	IconImageAssetId: opt(num, null),
})

export type StoreProductEntry = Read<typeof readStoreProduct>

const readSubscription = shape({
	name: opt(str, ""),
	description: opt(str, ""),
	displayPrice: opt(str, ""),
	priceInRobux: opt(num, null),
	subscriptionPeriod: opt(str, ""),
	iconImageAssetId: opt(num, null),
	isForSale: opt(bool, true),
})

export type SubscriptionEntry = Read<typeof readSubscription>

const readShopWidgets = shape({
	categories: opt(
		list(
			shape({
				name: opt(str, ""),
				items: opt(list(shape({ id: asId, type: opt(str, "") })), []),
			}),
		),
		[],
	),
})

export type ShopWidgets = Read<typeof readShopWidgets>

const readTitle = shape({ title: opt(str, "") })

const readShopOffers = shape({
	offers: opt(
		list(
			shape({
				offerStatus: opt(str, ""),
				expirationTimeInUTC: opt(str, ""),
				presentationData: opt(
					list(
						shape({
							type: opt(str, ""),
							banner: opt(
								shape({ title: opt(str, ""), modal: opt(shape({ body: opt(str, "") })) }),
							),
							menuBadge: opt(readTitle),
						}),
					),
					[],
				),
			}),
		),
		[],
	),
})

export type ShopOffers = Read<typeof readShopOffers>

export const store = {
	/** Chrome applies the page's CORS to content scripts, so only the background can read this. */
	passInfo: defineEndpoint({
		url: (p: { passId: GamePassId }) => `${APIS}/game-passes/v1/game-passes/${p.passId}/product-info`,
		parse: readPassInfo,
	}),

	passes: defineEndpoint({
		url: (p: { universeId: UniverseId; pageSize: number; cursor?: string }) =>
			`${APIS}/game-passes/v1/universes/${p.universeId}/game-passes`,
		query: (p) => ({ pageSize: p.pageSize, passView: "Full", pageToken: p.cursor || null }),
		parse: (json) => readPage(json, readGamePass, { items: "gamePasses", next: "nextPageToken" }),
	}),

	devProducts: defineEndpoint({
		url: (p: { universeId: UniverseId; cursor?: string }) =>
			`${APIS}/developer-products/v2/universes/${p.universeId}/developerproducts`,
		query: (p) => ({ limit: 400, cursor: p.cursor || null }),
		parse: (json) => readPage(json, readDevProduct, { items: "developerProducts" }),
	}),

	storeProducts: defineEndpoint({
		url: (p: { universeId: UniverseId; cursor?: string }) =>
			`${APIS}/experience-store/v1/universes/${p.universeId}/store`,
		query: (p) => ({ cursor: p.cursor ?? "", limit: 200 }),
		parse: (json) => readPage(json, readStoreProduct, { items: "developerProducts" }),
	}),

	subscriptions: defineEndpoint({
		url: () => `${APIS}/v1/subscriptions/active-subscription-products`,
		query: (p: { universeId: UniverseId }) => ({
			subscriptionProductType: 1,
			subscriptionProviderId: p.universeId,
		}),
		parse: (json) => listOf(json, "subscriptionProductsInfo", readSubscription),
	}),

	/** The Roblox Shop widgets on a game's page. Roblox's own page sends a fresh request id each time. */
	shopWidgets: defineEndpoint({
		url: () => `${APIS}/marketplace-widgets/v1/widgets/shop-widgets`,
		query: (p: { universeId: UniverseId; requestId: string }) => ({
			universeId: p.universeId,
			requestId: p.requestId,
		}),
		parse: readShopWidgets,
	}),

	/** Roblox Shop offers belong to the account, not a game. */
	shopOffers: defineEndpoint({
		url: () => `${APIS}/checkout/v1/offers`,
		query: () => ({ featureKeys: "ROBLOX_SHOP" }),
		parse: readShopOffers,
	}),
}
