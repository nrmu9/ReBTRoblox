import { asRecord, isId, isRecord, readPage, type WithId } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const ECONOMY = "https://economy.roblox.com"

/** An asset's details as Roblox sent them: Name, AssetTypeId, Created, Updated, Sales, Creator and more. */
export type AssetDetails = WithId<"AssetId">

const readAsset = (json: unknown): AssetDetails | null =>
	isRecord(json) && isId(json["AssetId"]) ? (json as AssetDetails) : null

export const economy = {
	/** Any asset, places included; forgets a moderated one. */
	assetDetails: defineEndpoint({
		url: (p: { assetId: number }) => `${ECONOMY}/v2/assets/${p.assetId}/details`,
		parse: readAsset,
	}),

	/** Your Robux. */
	currency: defineEndpoint({
		url: (p: { userId: number }) => `${ECONOMY}/v1/users/${p.userId}/currency`,
		parse: (json) =>
			isRecord(json) && Number.isSafeInteger(json["robux"]) ? { robux: json["robux"] as number } : null,
	}),

	/** Your Robux in and out over the last day, week or month, by kind, as salesTotal and the like. */
	transactionTotals: defineEndpoint({
		url: (p: { userId: number; timeFrame: "Day" | "Week" | "Month" }) =>
			`${ECONOMY}/v2/users/${p.userId}/transaction-totals`,
		query: (p) => ({ timeFrame: p.timeFrame, transactionType: "summary" }),
		parse: asRecord,
	}),

	/** A page of a user's or community's sales of one kind, pending ones included; items kept as Roblox sent them. */
	transactions: defineEndpoint({
		url: (p: { owner: "users" | "groups"; id: number; transactionType: string; cursor?: string }) =>
			`${ECONOMY}/v2/${p.owner}/${p.id}/transactions`,
		query: (p) => ({
			limit: 100,
			transactionType: p.transactionType,
			itemPricingType: p.owner === "users" ? "PaidAndLimited" : null,
			cursor: p.cursor || null,
		}),
		retries: 0,
		parse: (json) => readPage(json, asRecord),
	}),
}
