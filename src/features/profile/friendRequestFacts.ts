import { dateFormat, readChicagoTime } from "@/util/date"
import { field } from "@/api/check"
import { assertNever } from "@/util/never"

export interface FriendRequest {
	userId: number
	/** When it was sent, in ms. */
	sentAt: number | null
	/** Where it was sent from, numbered as Roblox's profile insights number it. */
	origin: number | null
	/** Sent from inside an experience Roblox names on the card itself. */
	fromExperience: boolean
	mutuals: number
}

// Roblox's names for where a request came from, as its insights number them.
const ORIGIN_NUMBERS: Record<string, number> = {
	PlayerSearch: 1,
	InGame: 2,
	UserProfile: 3,
	QqContactImporter: 4,
	WeChatContactImporter: 5,
	QrCode: 6,
	ProfileShare: 7,
	PhoneContactImporter: 8,
	OffNetworkFriendLink: 9,
	FriendRecommendations: 10,
}

const ORIGIN_TEXT: Record<number, string> = {
	1: "From search",
	2: "From an experience",
	3: "From your profile",
	4: "From QQ contacts",
	5: "From WeChat contacts",
	6: "From a QR code",
	7: "From a shared profile",
	8: "From phone contacts",
	9: "From a friend link",
	10: "From recommendations",
}

export const requestOriginText = (origin: number | null): string | null =>
	(origin !== null && ORIGIN_TEXT[origin]) || null

/** What the origin filter offers. Contacts of every kind count as one. */
export const ORIGIN_CHOICES: ReadonlyArray<{
	value: string
	label: string
	origins: readonly (number | null)[]
}> = [
	{ value: "2", label: "From an experience", origins: [2] },
	{ value: "1", label: "From search", origins: [1] },
	{ value: "3", label: "From your profile", origins: [3] },
	{ value: "10", label: "From recommendations", origins: [10] },
	{ value: "9", label: "From a friend link", origins: [9] },
	{ value: "6", label: "From a QR code", origins: [6] },
	{ value: "7", label: "From a shared profile", origins: [7] },
	{ value: "contacts", label: "From contacts", origins: [4, 5, 8] },
	{ value: "unknown", label: "From somewhere unknown", origins: [null] },
]

const asRecord = (value: unknown): Record<string, unknown> | null =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null

export const readRequests = (json: unknown): FriendRequest[] => {
	const entries = asRecord(json)?.["data"]

	if (!Array.isArray(entries)) {
		return []
	}

	const requests: FriendRequest[] = []

	for (const value of entries) {
		const entry = asRecord(value)
		const request = asRecord(entry?.["friendRequest"])
		const userId = Number(entry?.["id"] ?? request?.["senderId"])

		if (!Number.isSafeInteger(userId) || userId <= 0) {
			continue
		}

		const sentAt = readChicagoTime(request?.["sentAt"])
		const origin = ORIGIN_NUMBERS[String(request?.["originSourceType"])] ?? null

		requests.push({
			userId,
			sentAt,
			origin,
			fromExperience: Number(request?.["sourceUniverseId"]) > 0,
			mutuals: Array.isArray(entry?.["mutualFriendsList"]) ? entry["mutualFriendsList"].length : 0,
		})
	}

	return requests
}

const MINUTE = 60e3
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const SHOW_DAYS_UNDER = 7

export const sentText = (at: number, now: number): string => {
	const ago = Math.max(0, now - at)
	const count = (amount: number, unit: string) => `Sent ${amount} ${unit}${amount === 1 ? "" : "s"} ago`

	if (ago < MINUTE) {
		return "Sent just now"
	}

	if (ago < HOUR) {
		return count(Math.floor(ago / MINUTE), "minute")
	}

	if (ago < DAY) {
		return count(Math.floor(ago / HOUR), "hour")
	}

	if (ago < SHOW_DAYS_UNDER * DAY) {
		return count(Math.floor(ago / DAY), "day")
	}

	const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
	return `Sent ${dateFormat(new Date(at), sameYear ? "MMM D" : "MMM D, YYYY")}`
}

// Roblox's number for an account's creation date among profile insights.
const INSIGHT_ACCOUNT_CREATED = 6

export const readJoinDates = (json: unknown): Map<number, number> => {
	const joined = new Map<number, number>()
	const users = asRecord(json)?.["userInsights"]

	for (const user of Array.isArray(users) ? users : []) {
		const userId = Number(asRecord(user)?.["targetUser"])
		const insights = asRecord(user)?.["profileInsights"]

		if (!Number.isSafeInteger(userId) || userId <= 0 || !Array.isArray(insights)) {
			continue
		}

		for (const insight of insights) {
			const entry = asRecord(insight)

			if (entry?.["insightCase"] === INSIGHT_ACCOUNT_CREATED) {
				const seconds = Number(
					field(entry["accountCreationDateInsight"], "accountCreatedDateTime", "seconds"),
				)

				if (Number.isFinite(seconds) && seconds > 0) {
					joined.set(userId, seconds * 1000)
				}
			}
		}
	}

	return joined
}

export type RequestSort = "newest" | "oldest" | "mutuals" | "newAccounts" | "oldAccounts"

export interface RequestView {
	sort: RequestSort
	/** A value from ORIGIN_CHOICES, or "any". */
	origin: string
	withMutuals: boolean
	verifiedOnly: boolean
	/** Negative for accounts newer than that many days, positive for older. 0 for any. */
	accountDays: number
}

export const DEFAULT_VIEW: RequestView = {
	sort: "newest",
	origin: "any",
	withMutuals: false,
	verifiedOnly: false,
	accountDays: 0,
}

export const isDefaultView = (view: RequestView): boolean =>
	(Object.keys(DEFAULT_VIEW) as (keyof RequestView)[]).every((key) => view[key] === DEFAULT_VIEW[key])

export const needsJoinDates = (view: RequestView): boolean =>
	view.accountDays !== 0 || view.sort === "newAccounts" || view.sort === "oldAccounts"

export interface RequestFacts {
	joined: ReadonlyMap<number, number>
	verified: ReadonlySet<number>
}

const matches = (request: FriendRequest, view: RequestView, facts: RequestFacts, now: number) => {
	if (view.origin !== "any") {
		const choice = ORIGIN_CHOICES.find((option) => option.value === view.origin)

		if (!choice?.origins.includes(request.origin)) {
			return false
		}
	}

	if (view.withMutuals && request.mutuals <= 0) {
		return false
	}

	if (view.verifiedOnly && !facts.verified.has(request.userId)) {
		return false
	}

	if (view.accountDays !== 0) {
		const joined = facts.joined.get(request.userId)

		if (joined === undefined) {
			return false
		}

		const days = (now - joined) / DAY
		return view.accountDays < 0 ? days < -view.accountDays : days >= view.accountDays
	}

	return true
}

/** Unknown values go last whichever way it sorts. Ties keep Roblox's order. */
const sortValue = (request: FriendRequest, sort: RequestSort, facts: RequestFacts): number | undefined => {
	switch (sort) {
		case "newest":
			return request.sentAt === null ? undefined : -request.sentAt
		case "oldest":
			return request.sentAt ?? undefined
		case "mutuals":
			return -request.mutuals
		case "newAccounts": {
			const joined = facts.joined.get(request.userId)
			return joined === undefined ? undefined : -joined
		}
		case "oldAccounts":
			return facts.joined.get(request.userId)
		default:
			return assertNever(sort)
	}
}

export const viewRequests = (
	requests: readonly FriendRequest[],
	view: RequestView,
	facts: RequestFacts,
	now: number,
): FriendRequest[] =>
	requests
		.filter((request) => matches(request, view, facts, now))
		.map((request, index) => ({ request, index, value: sortValue(request, view.sort, facts) }))
		.toSorted((a, b) => {
			if (a.value === undefined || b.value === undefined) {
				return a.value === b.value ? a.index - b.index : a.value === undefined ? 1 : -1
			}

			return a.value - b.value || a.index - b.index
		})
		.map(({ request }) => request)
