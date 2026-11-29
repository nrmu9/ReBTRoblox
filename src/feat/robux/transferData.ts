import { injectScript } from "@/core/messaging"
import { isText } from "@/core/pageInput"
import { btrLocalStorage } from "@/core/storage"
import { getJson } from "@/core/util"
import { cursorParam } from "@/rbx/requests"
import { RobloxApi } from "@/rbx/RobloxApi"
import {
	fetchPost,
	LIMITS_URL,
	lookBackSince,
	parseLimits,
	sentAmounts,
	type Post,
	type PostAnswer,
	type SentAmounts,
	type TransferLimits,
} from "@/feat/robux/transfer"

// What the Send Robux dialog reads from Roblox, all of it reading only, and
// the way it posts, through Roblox's own client in the page.

/** Whether you have Roblox Plus is asked at most this often. */
const PLUS_KEEP_MS = 30 * 60e3

/** Your transfers are looked through again after this long. */
const SENT_KEEP_MS = 5 * 60e3

/** At most this many pages of transfers, 100 each, are read for the limits. */
const SENT_MAX_PAGES = 5

const plusAsked = new Map<number, Promise<boolean>>()

/**
 * Whether you have Roblox Plus, which transfers need. Read from your profile
 * header, as RoValra does, and kept for half an hour.
 */
export const hasRobloxPlus = (userId: number): Promise<boolean> => {
	const key = `robloxPlus-${userId}`
	const kept = btrLocalStorage.getItem<boolean>(key)

	if (typeof kept === "boolean") {
		return Promise.resolve(kept)
	}

	let asking = plusAsked.get(userId)

	if (!asking) {
		asking = RobloxApi.userProfiles
			.getComponents(userId, ["UserProfileHeader"])
			.catch(() => null)
			.then((json: any) => {
				const header = json?.components?.UserProfileHeader

				// No answer is not a no: it is asked again next time.
				if (!header) {
					return false
				}

				const plus = header.isRobloxPlus === true
				btrLocalStorage.setItem(key, plus, { expires: Date.now() + PLUS_KEEP_MS })
				return plus
			})
			.finally(() => plusAsked.delete(userId))

		plusAsked.set(userId, asking)
	}

	return asking
}

/** Roblox's limits on what you can send. */
export const getTransferLimits = async (): Promise<TransferLimits | null> =>
	parseLimits(await getJson(LIMITS_URL))

/** What you sent in the last day and 30 days, kept for a few minutes. */
export const getSentAmounts = async (userId: number): Promise<SentAmounts | null> => {
	const key = `robuxSent-${userId}`
	const kept = btrLocalStorage.getItem<SentAmounts>(key)

	if (kept && Number.isSafeInteger(kept.day) && Number.isSafeInteger(kept.month)) {
		return kept
	}

	const now = Date.now()
	const since = lookBackSince(now)
	const transactions: unknown[] = []
	let cursor = ""

	// Newest first, so reading stops at the first page that reaches back far enough.
	for (let page = 0; page < SENT_MAX_PAGES; page++) {
		const json = await getJson(
			`https://apis.roblox.com/transaction-records/v1/users/${userId}/transactions?limit=100&transactionType=CurrencyTransfer&itemPricingType=PaidAndLimited${cursorParam(cursor)}`,
		)

		if (!Array.isArray(json?.data)) {
			return null
		}

		transactions.push(...json.data)

		const oldest = Date.parse(String(json.data[json.data.length - 1]?.created))
		cursor = typeof json.nextPageCursor === "string" ? json.nextPageCursor : ""

		if (!cursor || oldest < since) {
			break
		}
	}

	const sent = sentAmounts(transactions, userId, now)
	btrLocalStorage.setItem(key, sent, { expires: now + SENT_KEEP_MS })
	return sent
}

/** Forgets what was sent, after sending more. */
export const forgetSentAmounts = (userId: number): void => {
	btrLocalStorage.removeItem(`robuxSent-${userId}`)
}

export interface Recipient {
	id: number
	username: string
	displayName: string
	verified: boolean
	headshot: string | null
	/** When they joined Roblox, or null if unknown. */
	created: Date | null
	friends: boolean | null
}

/** Who you're about to send to, as their profile shows them. */
export const getRecipient = async (me: number, userId: number): Promise<Recipient | null> => {
	const [profiles, user, headshot, friends] = await Promise.all([
		RobloxApi.userProfiles
			.getProfiles([userId], ["names.combinedName", "names.username", "isVerified"])
			.catch(() => null),
		getJson(`https://users.roblox.com/v1/users/${userId}`),
		getJson(
			`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`,
		),
		getJson(`https://friends.roblox.com/v1/users/${me}/friends/statuses?userIds=${userId}`),
	])

	const profile = profiles?.profileDetails?.find((entry: any) => entry?.userId === userId)
	const username = profile?.names?.username ?? user?.name

	if (typeof username !== "string") {
		return null
	}

	const created = Date.parse(user?.created)
	const status = friends?.data?.find((entry: any) => entry?.id === userId)?.status

	return {
		id: userId,
		username,
		displayName: String(profile?.names?.combinedName ?? user?.displayName ?? username),
		verified: profile?.isVerified === true || user?.hasVerifiedBadge === true,
		headshot: typeof headshot?.data?.[0]?.imageUrl === "string" ? headshot.data[0].imageUrl : null,
		created: Number.isFinite(created) ? new Date(created) : null,
		friends: typeof status === "string" ? status === "Friends" : null,
	}
}

/** The id of the account with this username, or null. */
export const findUserId = async (username: string): Promise<number | null> => {
	const json = await RobloxApi.users.getUsersByUsernames([username], true).catch(() => null)
	const id = json?.data?.find(
		(entry: any) => String(entry?.requestedUsername).toLowerCase() === username.toLowerCase(),
	)?.id

	return Number.isSafeInteger(id) ? id : null
}

// Posting through the page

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

const csrfToken = () =>
	document.querySelector<HTMLMetaElement>("meta[name='csrf-token']")?.dataset.token ?? ""

/**
 * Posts through Roblox's own client in the page, so Roblox's security checks
 * and verification work as on its own pages. Where that client isn't there,
 * a plain fetch does.
 */
export const pagePost: Post = (url, body) => {
	listen()

	const requestId = crypto.randomUUID()

	return new Promise<PostAnswer>((resolve) => {
		waiting.set(requestId, resolve)
		injectScript.call("robuxPost", requestId, url, body)
	}).then((answer) => (answer.status === -1 ? fetchPost(fetch.bind(window), csrfToken)(url, body) : answer))
}
