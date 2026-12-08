import { asRecord, bool, dict, readPage } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const RECORDS = "https://apis.roblox.com/transaction-records/v1/users"

export const transactions = {
	list: defineEndpoint({
		url: (p: { userId: number; transactionType: string; limit: number; cursor?: string }) =>
			`${RECORDS}/${p.userId}/transactions`,
		query: (p) => ({
			limit: p.limit,
			transactionType: p.transactionType,
			itemPricingType: "PaidAndLimited",
			cursor: p.cursor || null,
		}),
		parse: (json) => readPage(json, asRecord),
	}),

	/** Which kinds the history has at all, such as HasSale. */
	types: defineEndpoint({
		url: (p: { userId: number }) => `${RECORDS}/${p.userId}/transaction-types`,
		parse: dict(bool),
	}),
}
