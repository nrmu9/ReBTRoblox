import { api, callApi, guardWrite, isApiError, orNull } from "@/api"
import { thumbnails } from "@/api/cache"
import { injectScript } from "@/platform/messaging"
import { isText } from "@/platform/pageInput"
import { field } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import {
	lookBackSince,
	parseLimits,
	postAnswer,
	stepRequest,
	sentAmounts,
	type Post,
	type PostAnswer,
	type SentAmounts,
	type TransferLimits,
} from "@/features/robux/transfer"
import { MINUTE } from "@/util/time"

const PLUS_KEEP_MS = 30 * MINUTE

const SENT_KEEP_MS = 5 * MINUTE

const SENT_MAX_PAGES = 5

// Long enough for Roblox's own verification prompt, which the post waits on.
const PAGE_POST_TIMEOUT_MS = 5 * MINUTE

const plusAsked = new Map<number, Promise<boolean>>()

/** Read from the profile header, as RoValra does. */
export const hasRobloxPlus = (userId: number): Promise<boolean> => {
	const key = `robloxPlus-${userId}` as const
	const kept = btrLocalStorage.getItem(key)

	if (typeof kept === "boolean") {
		return Promise.resolve(kept)
	}

	let asking = plusAsked.get(userId)

	if (!asking) {
		asking = orNull(api.profiles.components({ userId, components: ["UserProfileHeader"] }))
			.then((json) => {
				const header = field(json, "components", "UserProfileHeader")

				// No answer isn't a no. It is asked again next time.
				if (!header) {
					return false
				}

				const plus = field(header, "isRobloxPlus") === true
				btrLocalStorage.setItem(key, plus, { expires: Date.now() + PLUS_KEEP_MS })
				return plus
			})
			.finally(() => plusAsked.delete(userId))

		plusAsked.set(userId, asking)
	}

	return asking
}

export const getTransferLimits = async (): Promise<TransferLimits | null> =>
	parseLimits((await orNull(api.transfer.limits()))?.json)

export const getSentAmounts = async (userId: number): Promise<SentAmounts | null> => {
	const key = `robuxSent-${userId}` as const
	const kept = btrLocalStorage.getItem(key)

	if (kept && Number.isSafeInteger(kept.day) && Number.isSafeInteger(kept.month)) {
		return kept
	}

	const now = Date.now()
	const since = lookBackSince(now)
	const transactions: unknown[] = []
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

		const oldest = Date.parse(String(page.items.at(-1)?.["created"]))
		cursor = page.next

		if (!cursor || oldest < since) {
			break
		}
	}

	const sent = sentAmounts(transactions, userId, now)
	btrLocalStorage.setItem(key, sent, { expires: now + SENT_KEEP_MS })
	return sent
}

export const forgetSentAmounts = (userId: number): void => {
	btrLocalStorage.removeItem(`robuxSent-${userId}`)
}

export interface Recipient {
	id: number
	username: string
	displayName: string
	verified: boolean
	headshot: string | null
	created: Date | null
	friends: boolean | null
}

/** Null when Roblox has no such person, undefined when it couldn't be asked. */
export const getRecipient = async (me: number, userId: number): Promise<Recipient | null | undefined> => {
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

	const list = profiles?.["profileDetails"]
	const profile = Array.isArray(list) ? list.find((entry) => field(entry, "userId") === userId) : undefined
	const username = field(profile, "names", "username") ?? user?.name

	if (typeof username !== "string") {
		return profiles === null && user === null ? undefined : null
	}

	const created = Date.parse(user?.created ?? "")
	const status = friends?.find((entry) => entry.id === userId)?.status

	return {
		id: userId,
		username,
		displayName: String(field(profile, "names", "combinedName") ?? user?.displayName ?? username),
		verified: field(profile, "isVerified") === true || user?.hasVerifiedBadge === true,
		headshot: headshot?.imageUrl || null,
		created: Number.isFinite(created) ? new Date(created) : null,
		friends: typeof status === "string" ? status === "Friends" : null,
	}
}

export const findUserId = async (username: string): Promise<number | null> => {
	const found = await orNull(api.users.byUsernames({ usernames: [username], excludeBannedUsers: true }))
	return (
		found?.find((entry) => entry.requestedUsername.toLowerCase() === username.toLowerCase())?.id ?? null
	)
}

const waiting = new Map<string, (answer: PostAnswer) => void>()
let listening = false

const listen = () => {
	if (listening) {
		return
	}

	listening = true
	injectScript.listen("robuxPostAnswer", (requestId, status, json) => {
		if (!isText(requestId, 100) || typeof status !== "number" || !isText(json, 100_000)) {
			return
		}

		const resolve = waiting.get(requestId)

		if (!resolve) {
			return
		}

		waiting.delete(requestId)

		let data: unknown = null
		try {
			data = JSON.parse(json)
		} catch {}

		resolve({ status, data })
	})
}

/** Roblox's page client runs its security checks. Status -1 means that client isn't there. */
export const pagePost: Post = async (step, params) => {
	const { url, body } = stepRequest(step, params)

	// Roblox's own client sends this one, so the guard is asked here.
	try {
		await guardWrite(`transfer.${step}`, url)
	} catch (err) {
		if (isApiError(err)) {
			return { status: 0, data: null }
		}
		throw err
	}

	listen()

	const requestId = crypto.randomUUID()
	const answer = await new Promise<PostAnswer>((resolve) => {
		// A page that never answers counts as no answer, so the dialog can close.
		const timer = setTimeout(() => {
			waiting.delete(requestId)
			resolve({ status: 0, data: null })
		}, PAGE_POST_TIMEOUT_MS)

		waiting.set(requestId, (answer) => {
			clearTimeout(timer)
			resolve(answer)
		})
		injectScript.call("robuxPost", requestId, url, body)
	})

	return answer.status === -1
		? postAnswer(callApi(`transfer.${step}`, params as never) as Promise<{ json: unknown }>)
		: answer
}
