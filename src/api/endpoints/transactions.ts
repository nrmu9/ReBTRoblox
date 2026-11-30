import { asRecord, readPage } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const RECORDS = "https://apis.roblox.com/transaction-records/v1/users"

export const transactions = {
	/** A page of your transactions of one kind, newest first, each kept as Roblox sent it. */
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

	/** Which kinds of transactions your history has at all, as HasSale and the like. */
	types: defineEndpoint({
		url: (p: { userId: number }) => `${RECORDS}/${p.userId}/transaction-types`,
		parse: asRecord,
	}),
}
