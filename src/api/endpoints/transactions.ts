import { bool, creatorType, dict, looseId, num, opt, readPage, shape, str, type Read } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import type { UserId } from "@/api/ids"

const RECORDS = "https://apis.roblox.com/transaction-records/v1/users"

const readPlace = shape({
	universeId: opt(looseId),
	placeId: opt(looseId),
	name: opt(str),
})

/** What was bought or sold, or for a transfer who sent it to whom. */
const readDetails = shape({
	id: opt(looseId),
	name: opt(str),
	type: opt(str),
	place: opt(readPlace),
	transferRequestId: opt(str),
	/** Sender, SenderRefund, Receiver and so on. */
	transferRole: opt(str),
	senderTargetId: opt(looseId),
	/** 1 is a person. */
	senderTargetType: opt(num),
	receiverTargetId: opt(looseId),
	receiverTargetType: opt(num),
	counterPartyName: opt(str),
})

/** One entry of the transaction history, as both the economy host and the records API send it. */
export const readTransactionRecord = shape({
	idHash: opt(str),
	purchaseToken: opt(str),
	/** ISO date. */
	created: opt(str),
	isPending: opt(bool),
	/** Signed: negative for Robux going out. */
	currency: opt(shape({ amount: opt(num) })),
	/** Who paid or was paid. A transfer's agent is Roblox itself. */
	agent: opt(shape({ id: opt(looseId), type: opt(creatorType), name: opt(str) })),
	details: opt(readDetails),
})

export type TransactionRecord = Read<typeof readTransactionRecord>

export const transactions = {
	list: defineEndpoint({
		url: (p: { userId: UserId; transactionType: string; limit: number; cursor?: string }) =>
			`${RECORDS}/${p.userId}/transactions`,
		query: (p) => ({
			limit: p.limit,
			transactionType: p.transactionType,
			itemPricingType: "PaidAndLimited",
			cursor: p.cursor || null,
		}),
		parse: (json) => readPage(json, readTransactionRecord),
	}),

	/** Which kinds the history has at all, such as HasSale. */
	types: defineEndpoint({
		url: (p: { userId: UserId }) => `${RECORDS}/${p.userId}/transaction-types`,
		parse: dict(bool),
	}),
}
