import { asId, asInt, asRecord, bool, listOf, num, opt, readPage, shape, str, type Read } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { readEconomyCreator } from "@/api/endpoints/economy"

// Passes, developer products and subscriptions a game sells, plus the Roblox Shop shown beside them.

const APIS = "https://apis.roblox.com"

const readPassInfo = shape({
	/** The pass id. */
	TargetId: asId,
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

export const store = {
	/** Chrome applies the page's CORS to content scripts, so only the background can read this. */
	passInfo: defineEndpoint({
		url: (p: { passId: number }) => `${APIS}/game-passes/v1/game-passes/${p.passId}/product-info`,
		parse: readPassInfo,
	}),

	passes: defineEndpoint({
		url: (p: { universeId: number; pageSize: number; cursor?: string }) =>
			`${APIS}/game-passes/v1/universes/${p.universeId}/game-passes`,
		query: (p) => ({ pageSize: p.pageSize, passView: "Full", pageToken: p.cursor || null }),
		parse: (json) => readPage(json, asRecord, { items: "gamePasses", next: "nextPageToken" }),
	}),

	devProducts: defineEndpoint({
		url: (p: { universeId: number; cursor?: string }) =>
			`${APIS}/developer-products/v2/universes/${p.universeId}/developerproducts`,
		query: (p) => ({ limit: 400, cursor: p.cursor || null }),
		parse: (json) => readPage(json, asRecord, { items: "developerProducts" }),
	}),

	storeProducts: defineEndpoint({
		url: (p: { universeId: number; cursor?: string }) =>
			`${APIS}/experience-store/v1/universes/${p.universeId}/store`,
		query: (p) => ({ cursor: p.cursor ?? "", limit: 200 }),
		parse: (json) => readPage(json, asRecord, { items: "developerProducts" }),
	}),

	subscriptions: defineEndpoint({
		url: () => `${APIS}/v1/subscriptions/active-subscription-products`,
		query: (p: { universeId: number }) => ({
			subscriptionProductType: 1,
			subscriptionProviderId: p.universeId,
		}),
		parse: (json) => listOf(json, "subscriptionProductsInfo", asRecord),
	}),

	/** The Roblox Shop widgets on a game's page. Roblox's own page sends a fresh request id each time. */
	shopWidgets: defineEndpoint({
		url: () => `${APIS}/marketplace-widgets/v1/widgets/shop-widgets`,
		query: (p: { universeId: number; requestId: string }) => ({
			universeId: p.universeId,
			requestId: p.requestId,
		}),
		parse: asRecord,
	}),

	/** Roblox Shop offers belong to the account, not a game. */
	shopOffers: defineEndpoint({
		url: () => `${APIS}/checkout/v1/offers`,
		query: () => ({ featureKeys: "ROBLOX_SHOP" }),
		parse: asRecord,
	}),
}
