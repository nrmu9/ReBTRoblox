import {
	asId,
	asInt,
	bool,
	creatorType,
	dict,
	isInt,
	isRecord,
	num,
	opt,
	readPage,
	shape,
	str,
	type Read,
} from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { readTransactionRecord } from "@/api/endpoints/transactions"
import { asAssetId, type AssetId, type GroupId, type UserId } from "@/api/ids"

const ECONOMY = "https://economy.roblox.com"

export type TransactionOwner = { owner: "users"; id: UserId } | { owner: "groups"; id: GroupId }

/** The creator in the economy's capitalised fields, which game pass info shares. */
export const readEconomyCreator = shape({
	Id: opt(asId, null),
	CreatorTargetId: opt(asId, null),
	Name: opt(str, ""),
	CreatorType: opt(creatorType, null),
	HasVerifiedBadge: opt(bool, false),
})

const readAsset = shape({
	AssetId: asAssetId,
	Name: opt(str, ""),
	Description: opt(str, ""),
	AssetTypeId: opt(asId, null),
	/** ISO date. */
	Created: opt(str, ""),
	Updated: opt(str, ""),
	Sales: opt(asInt, null),
	PriceInRobux: opt(num, null),
	IsForSale: opt(bool, false),
	IsLimited: opt(bool, false),
	IsLimitedUnique: opt(bool, false),
	Creator: opt(readEconomyCreator, null),
})

export type AssetDetails = Read<typeof readAsset>

export const economy = {
	/** Works for places too. Answers nothing for a moderated asset. */
	assetDetails: defineEndpoint({
		url: (p: { assetId: AssetId }) => `${ECONOMY}/v2/assets/${p.assetId}/details`,
		parse: readAsset,
	}),

	currency: defineEndpoint({
		url: (p: { userId: UserId }) => `${ECONOMY}/v1/users/${p.userId}/currency`,
		parse: (json) => (isRecord(json) && isInt(json["robux"]) ? { robux: json["robux"] } : null),
	}),

	/** Robux in and out by kind, with fields such as salesTotal. */
	transactionTotals: defineEndpoint({
		url: (p: { userId: UserId; timeFrame: "Day" | "Week" | "Month" }) =>
			`${ECONOMY}/v2/users/${p.userId}/transaction-totals`,
		query: (p) => ({ timeFrame: p.timeFrame, transactionType: "summary" }),
		parse: dict(num),
	}),

	/** Includes pending sales. */
	transactions: defineEndpoint({
		url: (p: TransactionOwner & { transactionType: string; cursor?: string }) =>
			`${ECONOMY}/v2/${p.owner}/${p.id}/transactions`,
		query: (p) => ({
			limit: 100,
			transactionType: p.transactionType,
			itemPricingType: p.owner === "users" ? "PaidAndLimited" : null,
			cursor: p.cursor || null,
		}),
		retries: 0,
		parse: (json) => readPage(json, readTransactionRecord),
	}),
}
