import { asInt, bool, opt, shape } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import type { UserId } from "@/api/ids"

const TRANSFER_API = "https://apis.roblox.com/transfer/v1/robux-transfer"

export const LIMITS_URL = `${TRANSFER_API}/user-transfer-limit`
export const INITIATE_URL = `${TRANSFER_API}/initiate-transfer`
export const PROCESS_URL = `${TRANSFER_API}/process-transfer/`
export const PARENT_REQUEST_URL = "https://apis.roblox.com/child-requests-api/v1/send-request-to-all-parents"

export const processUrl = (transferId: string): string => `${PROCESS_URL}${encodeURIComponent(transferId)}`

/** Accepts any body because the transfer reads Roblox's errors from it. */
const answer = (json: unknown) => ({ json })

const readLimits = shape({
	perTransferLimit: asInt,
	dailyLimit: asInt,
	monthlyLimit: asInt,
	isParentBound: opt(bool, false),
})

export interface TransferLimits {
	perTransfer: number
	daily: number
	monthly: number
	/** The account is supervised, so a parent consents to each transfer. */
	parentBound: boolean
}

export const readTransferLimits = (json: unknown): TransferLimits | null => {
	const limits = readLimits(json)

	return (
		limits && {
			perTransfer: limits.perTransferLimit,
			daily: limits.dailyLimit,
			monthly: limits.monthlyLimit,
			parentBound: limits.isParentBound,
		}
	)
}

export const transfer = {
	limits: defineEndpoint({
		url: () => LIMITS_URL,
		parse: readTransferLimits,
	}),

	initiate: defineEndpoint({
		method: "POST",
		write: true,
		what: "start a Robux transfer",
		url: () => INITIATE_URL,
		body: (p: { transferOrigin: number; recipientId: UserId }) => ({
			transferOrigin: p.transferOrigin,
			recipientId: p.recipientId,
		}),
		parse: answer,
	}),

	process: defineEndpoint({
		method: "POST",
		write: true,
		what: "send Robux",
		url: (p: { transferId: string; robuxAmount: number }) => processUrl(p.transferId),
		body: (p) => ({ robuxAmount: p.robuxAmount }),
		parse: answer,
	}),

	askParents: defineEndpoint({
		method: "POST",
		write: true,
		what: "ask a parent to approve a Robux transfer",
		url: () => PARENT_REQUEST_URL,
		body: (p: { transferId: string; amount: number }) => ({
			requestType: "SendTransfer",
			requestDetails: {
				transferType: "Robux",
				transferId: p.transferId,
				robuxTransferAmount: p.amount,
			},
		}),
		parse: answer,
	}),
}
