import { formatRobux } from "@/feat/robux/amounts"

// On the website `Post` is Roblox's own HTTP client, so its verification dialog still runs.

const TRANSFER_API = "https://apis.roblox.com/transfer/v1/robux-transfer"

export const LIMITS_URL = `${TRANSFER_API}/user-transfer-limit`
export const INITIATE_URL = `${TRANSFER_API}/initiate-transfer`
export const PARENT_REQUEST_URL = "https://apis.roblox.com/child-requests-api/v1/send-request-to-all-parents"

const TRANSFER_ID = /^(?:RXT-)?(\d{1,30})$/

export const processUrl = (transferId: string): string =>
	`${TRANSFER_API}/process-transfer/${encodeURIComponent(transferId)}`

/** Every address a transfer posts to, so the page side posts nowhere else. */
export const isTransferPostUrl = (url: string): boolean =>
	url === INITIATE_URL ||
	url === PARENT_REQUEST_URL ||
	(url.startsWith(`${TRANSFER_API}/process-transfer/`) &&
		TRANSFER_ID.test(decodeURIComponent(url.slice(`${TRANSFER_API}/process-transfer/`.length))))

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

export type Post = (url: string, body: unknown) => Promise<PostAnswer>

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

	const first = Array.isArray(data.errors) ? data.errors[0] : null
	if (isRecord(first)) {
		const message = first.userFacingMessage ?? first.message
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
	Array.isArray(data.ampRecourseActions) &&
	data.ampRecourseActions.includes("ParentConsentRecourse")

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

	const started = await post(INITIATE_URL, { transferOrigin: TRANSFER_ORIGIN, recipientId })
	// Sent back as Roblox gave it, RXT- prefix and all, as its apps do.
	const given = isRecord(started.data) ? String(started.data.transferRequestId ?? "") : ""
	const transferId = parseTransferId(given)

	if (!ok(started) || !transferId) {
		return {
			kind: "failed",
			message: errorMessage(started.data) ?? "Roblox wouldn't start the transfer. Nothing was sent.",
			unsure: false,
		}
	}

	const sent = await post(processUrl(given), { robuxAmount: amount })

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

	return ok(
		await post(PARENT_REQUEST_URL, {
			requestType: "SendTransfer",
			requestDetails: { transferType: "Robux", transferId: id, robuxTransferAmount: amount },
		}),
	)
}

/** Knows nothing of Roblox's security checks, so only used where Roblox's own client isn't. */
export const fetchPost = (fetchImpl: typeof fetch, csrfToken: () => string): Post => {
	// A token Roblox handed back is kept for the next request.
	let given: string | null = null

	return async (url, body) => {
		let token = given ?? csrfToken()

		for (let attempt = 0; attempt < 2; attempt++) {
			let res: Response

			try {
				res = await fetchImpl(url, {
					method: "POST",
					credentials: "include",
					headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
					body: JSON.stringify(body),
				})
			} catch {
				return { status: 0, data: null }
			}

			const newToken = res.status === 403 ? res.headers.get("x-csrf-token") : null

			if (newToken && attempt === 0) {
				token = given = newToken
				continue
			}

			return { status: res.status, data: await res.json().catch(() => null) }
		}

		return { status: 0, data: null }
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
		parentBound: json.isParentBound === true,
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
		if (!isRecord(transaction) || !isRecord(transaction.details) || !isRecord(transaction.currency)) {
			continue
		}

		const { details } = transaction
		const amount = Number(transaction.currency.amount)
		const at = Date.parse(String(transaction.created))
		const role = details.transferRole

		if (
			String(details.senderTargetId) !== String(userId) ||
			!Number.isFinite(amount) ||
			!Number.isFinite(at)
		) {
			continue
		}

		if (role !== "Sender" && role !== "SenderRefund") {
			continue
		}

		const key = String(details.transferRequestId ?? transaction.idHash ?? `${at}:${amount}`)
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
