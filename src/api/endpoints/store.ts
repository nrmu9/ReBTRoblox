import { asRecord, isId, isRecord, listOf, readPage, type WithId } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

// What a game sells: passes, developer products, subscriptions, and Roblox's shop beside them.

const APIS = "https://apis.roblox.com"

/** A pass's product info as Roblox sent it: Name, PriceInRobux, Created, Updated, Sales and more. */
export type PassInfo = WithId<"TargetId">

const readPassInfo = (json: unknown): PassInfo | null =>
	isRecord(json) && isId(json["TargetId"]) ? (json as PassInfo) : null

export const store = {
	/** Chrome only lets the background read this, as the page's CORS applies to content scripts. */
	passInfo: defineEndpoint({
		url: (p: { passId: number }) => `${APIS}/game-passes/v1/game-passes/${p.passId}/product-info`,
		parse: readPassInfo,
	}),

	/** A page of a game's passes, each kept as Roblox sent it. */
	passes: defineEndpoint({
		url: (p: { universeId: number; pageSize: number; cursor?: string }) =>
			`${APIS}/game-passes/v1/universes/${p.universeId}/game-passes`,
		query: (p) => ({ pageSize: p.pageSize, passView: "Full", pageToken: p.cursor || null }),
		parse: (json) => readPage(json, asRecord, { items: "gamePasses", next: "nextPageToken" }),
	}),

	/** A page of a game's developer products, each kept as Roblox sent it. */
	devProducts: defineEndpoint({
		url: (p: { universeId: number; cursor?: string }) =>
			`${APIS}/developer-products/v2/universes/${p.universeId}/developerproducts`,
		query: (p) => ({ limit: 400, cursor: p.cursor || null }),
		parse: (json) => readPage(json, asRecord, { items: "developerProducts" }),
	}),

	/** A page of the products a game's own store lists; the cursor is always sent, empty at first. */
	storeProducts: defineEndpoint({
		url: (p: { universeId: number; cursor?: string }) =>
			`${APIS}/experience-store/v1/universes/${p.universeId}/store`,
		query: (p) => ({ cursor: p.cursor ?? "", limit: 200 }),
		parse: (json) => readPage(json, asRecord, { items: "developerProducts" }),
	}),

	/** A game's subscriptions on sale now, each kept as Roblox sent it. */
	subscriptions: defineEndpoint({
		url: () => `${APIS}/v1/subscriptions/active-subscription-products`,
		query: (p: { universeId: number }) => ({
			subscriptionProductType: 1,
			subscriptionProviderId: p.universeId,
		}),
		parse: (json) => listOf(json, "subscriptionProductsInfo", asRecord),
	}),

	/** The Roblox Shop widgets on a game's page; Roblox's own page asks with a fresh request id each time. */
	shopWidgets: defineEndpoint({
		url: () => `${APIS}/marketplace-widgets/v1/widgets/shop-widgets`,
		query: (p: { universeId: number; requestId: string }) => ({
			universeId: p.universeId,
			requestId: p.requestId,
		}),
		parse: asRecord,
	}),

	/** Roblox Shop offers, which are the account's, not a game's. */
	shopOffers: defineEndpoint({
		url: () => `${APIS}/checkout/v1/offers`,
		query: () => ({ featureKeys: "ROBLOX_SHOP" }),
		parse: asRecord,
	}),
}
