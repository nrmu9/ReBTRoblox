import { api, callApi, guardWrite, isApiError, orNull } from "@/api"
import type { TransactionRecord } from "@/api/endpoints/transactions"
import { thumbnails } from "@/api/cache"
import { injectScript } from "@/platform/messaging"
import { pageEvent, text } from "@/platform/pageEvents"
import { num } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import {
	lookBackSince,
	pageAnswerOf,
	postAnswer,
	stepRequest,
	sentAmounts,
	type Post,
	type PageAnswer,
	type SentAmounts,
	type TransferLimits,
} from "@/features/robux/transfer"
import { MINUTE } from "@/util/time"
import type { UserId } from "@/api/ids"

const SENT_KEEP_MS = 5 * MINUTE

const SENT_MAX_PAGES = 5

// Long enough for Roblox's own verification prompt, which the post waits on.
const PAGE_POST_TIMEOUT_MS = 5 * MINUTE

export const getTransferLimits = (): Promise<TransferLimits | null> => orNull(api.transfer.limits())

export const getSentAmounts = async (userId: UserId): Promise<SentAmounts | null> => {
	const key = `robuxSent-${userId}` as const
	const kept = btrLocalStorage.getItem(key)

	if (kept && Number.isSafeInteger(kept.day) && Number.isSafeInteger(kept.month)) {
		return kept
	}

	const now = Date.now()
	const since = lookBackSince(now)
	const transactions: TransactionRecord[] = []
	let cursor = ""

	// Newest first, so reading stops at the first page that reaches back far enough.
	// Paced, so a 429 fails this read alone rather than holding the whole host.
	for (let pages = 0; pages < SENT_MAX_PAGES; pages++) {
		const page = await orNull(
			api.transactions.list(
				{ userId, transactionType: "CurrencyTransfer", limit: 100, cursor },
				{ paced: true, retries: 0 },
			),
		)

		if (!page) {
			return null
		}

		transactions.push(...page.items)

		const oldest = Date.parse(String(page.items.at(-1)?.created))
		cursor = page.next

		if (!cursor || oldest < since) {
			break
		}
	}

	const sent = sentAmounts(transactions, userId, now)
	btrLocalStorage.setItem(key, sent, { expires: now + SENT_KEEP_MS })
	return sent
}

export const forgetSentAmounts = (userId: UserId): void => {
	btrLocalStorage.removeItem(`robuxSent-${userId}`)
}

export interface Recipient {
	id: UserId
	username: string
	displayName: string
	verified: boolean
	headshot: string | null
	created: Date | null
	friends: boolean | null
}

/** Null when Roblox has no such person, undefined when it couldn't be asked. */
export const getRecipient = async (me: UserId, userId: UserId): Promise<Recipient | null | undefined> => {
	const [profiles, user, headshot, friends] = await Promise.all([
		orNull(
			api.profiles.details({
				userIds: [userId],
				fields: ["names.combinedName", "names.username", "isVerified"],
			}),
		),
		orNull(api.users.byId({ userId })),
		thumbnails.lookup({ type: "AvatarHeadShot", id: userId, size: "150x150" }),
		orNull(api.friends.statuses({ userId: me, userIds: [userId] })),
	])

	const profile = profiles?.find((entry) => entry.userId === userId)
	const username = profile?.names.username ?? user?.name

	if (username === undefined) {
		return profiles === null && user === null ? undefined : null
	}

	const created = Date.parse(user?.created ?? "")
	const status = friends?.find((entry) => entry.id === userId)?.status

	return {
		id: userId,
		username,
		displayName: profile?.names.combinedName ?? user?.displayName ?? username,
		verified: profile?.isVerified === true || user?.hasVerifiedBadge === true,
		headshot: headshot?.imageUrl || null,
		created: Number.isFinite(created) ? new Date(created) : null,
		friends: typeof status === "string" ? status === "Friends" : null,
	}
}

const robuxPostAnswerEvent = pageEvent("robuxPostAnswer", text(100), num, text(100_000))

const waiting = new Map<string, (answer: PageAnswer) => void>()
let listening = false

const listen = () => {
	if (listening) {
		return
	}

	listening = true
	injectScript.listen(robuxPostAnswerEvent, (requestId, status, json) => {
		const resolve = waiting.get(requestId)

		if (!resolve) {
			return
		}

		waiting.delete(requestId)

		let data: unknown = null
		try {
			data = JSON.parse(json)
		} catch {}

		resolve(pageAnswerOf(status, data))
	})
}

/** Roblox's page client runs its security checks. Without that client the extension posts itself. */
export const pagePost: Post = async (step, params) => {
	const { url, body } = stepRequest(step, params)

	// Roblox's own client sends this one, so the guard is asked here.
	try {
		await guardWrite(`transfer.${step}`, url)
	} catch (err) {
		if (isApiError(err)) {
			return { kind: "unanswered", data: null }
		}
		throw err
	}

	listen()

	const requestId = crypto.randomUUID()
	const answer = await new Promise<PageAnswer>((resolve) => {
		// A page that never answers counts as no answer, so the dialog can close.
		const timer = setTimeout(() => {
			waiting.delete(requestId)
			resolve({ kind: "unanswered", data: null })
		}, PAGE_POST_TIMEOUT_MS)

		waiting.set(requestId, (answer) => {
			clearTimeout(timer)
			resolve(answer)
		})
		injectScript.call("robuxPost", requestId, url, body)
	})

	return answer.kind === "noClient"
		? postAnswer(callApi(`transfer.${step}`, params as never) as Promise<{ json: unknown }>)
		: answer
}
