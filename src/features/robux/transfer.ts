import { csrfStore } from "@/api/csrf"
import { endpointRequest, type Endpoint } from "@/api/endpoint"
import { INITIATE_URL, PARENT_REQUEST_URL, PROCESS_URL, transfer } from "@/api/endpoints/transfer"
import { createClient, isApiError } from "@/api/request"
import { formatRobux } from "@/features/robux/amounts"

// On the website `Post` is Roblox's own HTTP client, so its verification dialog still runs.

export { INITIATE_URL, LIMITS_URL, PARENT_REQUEST_URL, processUrl } from "@/api/endpoints/transfer"

const TRANSFER_ID = /^(?:RXT-)?(\d{1,30})$/

/** Every address a transfer posts to, so the page side posts nowhere else. */
export const isTransferPostUrl = (url: string): boolean =>
	url === INITIATE_URL ||
	url === PARENT_REQUEST_URL ||
	(url.startsWith(PROCESS_URL) && TRANSFER_ID.test(decodeURIComponent(url.slice(PROCESS_URL.length))))

/** The least Roblox lets you send at once, as RoValra found from Roblox's apps. */
export const MIN_TRANSFER = 10

/** What Roblox's apps tell the transfer API a transfer started from. 1 is a profile. */
const TRANSFER_ORIGIN = 1

/** How long the daily and monthly limits look back, as Roblox counts them. */
const DAY_MS = 24 * 60 * 60e3
const MONTH_MS = 30 * DAY_MS

export interface PostAnswer {
	/** The HTTP status, or 0 when no answer came, or the check Roblox asked for was not passed. */
	status: number
	data: unknown
}

export type TransferStep = "initiate" | "process" | "askParents"

export type StepParams<S extends TransferStep> =
	(typeof transfer)[S] extends Endpoint<infer P, unknown> ? P : never

/** Sends one step of a transfer, as the transfer endpoints in the api registry define it. */
export type Post = <S extends TransferStep>(step: S, params: StepParams<S>) => Promise<PostAnswer>

const stepEndpoint = <S extends TransferStep>(step: S) =>
	transfer[step] as unknown as Endpoint<StepParams<S>, { json: unknown }>

/** The address and body a step posts, for a client other than ours. */
export const stepRequest = <S extends TransferStep>(step: S, params: StepParams<S>) => {
	const request = endpointRequest(`transfer.${step}`, stepEndpoint(step), params)
	return { url: request.url, body: request.json }
}

/** A failed request still says why, in its status and answer. */
export const postAnswer = (answer: Promise<{ json: unknown }>): Promise<PostAnswer> =>
	answer.then(
		({ json }) => ({ status: 200, data: json }),
		(err: unknown) => {
			if (!isApiError(err)) {
				throw err
			}
			return {
				status: err.kind === "status" || err.kind === "invalid" ? err.status : 0,
				data: err.data,
			}
		},
	)

export type TransferResult =
	| { kind: "sent"; transferId: string }
	| { kind: "parentConsent"; transferId: string }
	/** `unsure` when the amount may have gone out without Roblox saying so. */
	| { kind: "failed"; message: string; unsure: boolean }

const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value)

const ok = (answer: PostAnswer) => answer.status >= 200 && answer.status < 300

export const errorMessage = (data: unknown): string | null => {
	if (!isRecord(data)) {
		return null
	}

	for (const key of ["errorMessage", "message", "failureReason", "userFacingMessage"]) {
		if (typeof data[key] === "string" && data[key]) {
			return data[key] as string
		}
	}

	const first = Array.isArray(data["errors"]) ? data["errors"][0] : null
	if (isRecord(first)) {
		const message = first["userFacingMessage"] ?? first["message"]
		if (typeof message === "string" && message) {
			return message
		}
	}

	return null
}

export const parseTransferId = (value: unknown): string | null =>
	typeof value === "string" || typeof value === "number"
		? (TRANSFER_ID.exec(String(value))?.[1] ?? null)
		: null

const needsParent = (data: unknown) =>
	isRecord(data) &&
	Array.isArray(data["ampRecourseActions"]) &&
	data["ampRecourseActions"].includes("ParentConsentRecourse")

/** The only function that sends Robux. */
export const sendRobuxTransfer = async (
	recipientId: number,
	amount: number,
	post: Post,
): Promise<TransferResult> => {
	if (!Number.isSafeInteger(recipientId) || recipientId <= 0) {
		return { kind: "failed", message: "That person can't be found.", unsure: false }
	}

	if (!Number.isSafeInteger(amount) || amount < MIN_TRANSFER) {
		return { kind: "failed", message: `You can send ${MIN_TRANSFER} Robux or more.`, unsure: false }
	}

	const started = await post("initiate", { transferOrigin: TRANSFER_ORIGIN, recipientId })
	// Sent back as Roblox gave it, RXT- prefix and all, as its apps do.
	const given = isRecord(started.data) ? String(started.data["transferRequestId"] ?? "") : ""
	const transferId = parseTransferId(given)

	if (!ok(started) || !transferId) {
		return {
			kind: "failed",
			message: errorMessage(started.data) ?? "Roblox wouldn't start the transfer. Nothing was sent.",
			unsure: false,
		}
	}

	const sent = await post("process", { transferId: given, robuxAmount: amount })

	if (ok(sent)) {
		return { kind: "sent", transferId }
	}

	if (needsParent(sent.data)) {
		return { kind: "parentConsent", transferId }
	}

	if (sent.status === 0) {
		return {
			kind: "failed",
			message:
				errorMessage(sent.data) ??
				"Roblox didn't say whether it went through. Check your transactions before you try again.",
			unsure: true,
		}
	}

	return {
		kind: "failed",
		message: errorMessage(sent.data) ?? `Roblox refused the transfer (error ${sent.status}).`,
		unsure: false,
	}
}

export const askParentsToSend = async (transferId: string, amount: number, post: Post): Promise<boolean> => {
	const id = parseTransferId(transferId)

	if (!id) {
		return false
	}

	return ok(await post("askParents", { transferId: id, amount }))
}

/** @deprecated use `api.transfer`; a client on its own fetch, for tests */
export const fetchPost = (fetchImpl: typeof fetch, csrfToken: () => string): Post => {
	const client = createClient({
		fetch: () => fetchImpl,
		csrf: csrfStore(csrfToken),
		blocked: () => Promise.resolve(false),
	})

	return (step, params) => {
		const endpoint = stepEndpoint(step)
		return postAnswer(
			client.request(endpointRequest(`transfer.${step}`, endpoint, params), endpoint.parse),
		)
	}
}

export interface TransferLimits {
	perTransfer: number
	daily: number
	monthly: number
	/** The account is supervised, so a parent consents to each transfer. */
	parentBound: boolean
}

export const parseLimits = (json: unknown): TransferLimits | null => {
	if (!isRecord(json)) {
		return null
	}

	const { perTransferLimit, dailyLimit, monthlyLimit } = json

	if (![perTransferLimit, dailyLimit, monthlyLimit].every((limit) => Number.isSafeInteger(limit))) {
		return null
	}

	return {
		perTransfer: perTransferLimit as number,
		daily: dailyLimit as number,
		monthly: monthlyLimit as number,
		parentBound: json["isParentBound"] === true,
	}
}

export interface SentAmounts {
	day: number
	month: number
}

/** A refunded transfer counts as not sent. */
export const sentAmounts = (transactions: readonly unknown[], userId: number, now: number): SentAmounts => {
	const byTransfer = new Map<string, { robux: number; at: number }>()

	for (const transaction of transactions) {
		if (
			!isRecord(transaction) ||
			!isRecord(transaction["details"]) ||
			!isRecord(transaction["currency"])
		) {
			continue
		}

		const { details } = transaction
		const amount = Number(transaction["currency"]["amount"])
		const at = Date.parse(String(transaction["created"]))
		const role = details["transferRole"]

		if (
			String(details["senderTargetId"]) !== String(userId) ||
			!Number.isFinite(amount) ||
			!Number.isFinite(at)
		) {
			continue
		}

		if (role !== "Sender" && role !== "SenderRefund") {
			continue
		}

		const key = String(details["transferRequestId"] ?? transaction["idHash"] ?? `${at}:${amount}`)
		const entry = byTransfer.get(key) ?? { robux: 0, at }

		if (role === "Sender" && amount < 0) {
			entry.robux += -amount
			entry.at = Math.min(entry.at, at)
		} else if (role === "SenderRefund" && amount > 0) {
			entry.robux -= amount
		}

		byTransfer.set(key, entry)
	}

	const sent = { day: 0, month: 0 }

	for (const { robux, at } of byTransfer.values()) {
		if (robux <= 0) {
			continue
		}

		if (at > now - DAY_MS) {
			sent.day += robux
		}

		if (at > now - MONTH_MS) {
			sent.month += robux
		}
	}

	return sent
}

export const lookBackSince = (now: number): number => now - MONTH_MS

export interface Allowance {
	max: number
	reason: "perTransfer" | "daily" | "monthly" | "balance"
}

export const allowance = (limits: TransferLimits, sent: SentAmounts, balance: number): Allowance => {
	const options: Allowance[] = [
		{ max: limits.perTransfer, reason: "perTransfer" },
		{ max: limits.daily - sent.day, reason: "daily" },
		{ max: limits.monthly - sent.month, reason: "monthly" },
		{ max: balance, reason: "balance" },
	]

	const smallest = options.reduce((least, option) => (option.max < least.max ? option : least))
	return { max: Math.max(0, smallest.max), reason: smallest.reason }
}

const LIMIT_REASONS: Record<Allowance["reason"], string> = {
	perTransfer: "the most for one transfer",
	daily: "what's left of your daily limit",
	monthly: "what's left of your monthly limit",
	balance: "all the Robux you have",
}

const SPENT_LIMITS: Record<Allowance["reason"], string> = {
	perTransfer: "You can't send Robux right now.",
	daily: "You've reached your daily limit for sending Robux.",
	monthly: "You've reached your monthly limit for sending Robux.",
	balance: `You need at least ${MIN_TRANSFER} Robux to send any.`,
}

export const limitsText = (allowed: Allowance, parentBound: boolean): string => {
	const text =
		allowed.max < MIN_TRANSFER
			? SPENT_LIMITS[allowed.reason]
			: `You can send up to ${formatRobux(allowed.max)} Robux right now, ${LIMIT_REASONS[allowed.reason]}.`

	return parentBound ? `${text} A parent has to approve each transfer.` : text
}

export const amountProblem = (amount: number | null, allowed: Allowance): string | null => {
	if (amount === null || !Number.isSafeInteger(amount)) {
		return "Enter a whole number of Robux."
	}

	if (amount < MIN_TRANSFER) {
		return `You can send ${MIN_TRANSFER} Robux or more.`
	}

	if (amount > allowed.max) {
		switch (allowed.reason) {
			case "balance":
				return "You don't have that many Robux."
			case "perTransfer":
				return `You can send up to ${formatRobux(allowed.max)} Robux at a time.`
			case "daily":
				return `You can send ${formatRobux(allowed.max)} more Robux today.`
			case "monthly":
				return `You can send ${formatRobux(allowed.max)} more Robux this month.`
		}
	}

	return null
}
