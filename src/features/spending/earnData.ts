import {
	byCreator,
	byExperience,
	groupBy,
	itemTypeLabel,
	type GroupTotal,
	type SpendRecord,
	type Total,
} from "@/features/spending/data"

// No browser APIs here, so it can be unit tested on its own.

const HOUR = 60 * 60e3
const DAY = 24 * HOUR

interface EarnSource {
	/** Roblox's transactionType. */
	type: string
	/** The flag in transaction-records' transaction-types that says the history has any. */
	has: string
	label: string
	/** Robux from other people rather than earned. */
	received?: boolean
	/** Roblox holds these for a while before they can be spent. */
	pends?: boolean
	checkEvery: number
}

export const EARN_SOURCES = {
	Sale: { type: "Sale", has: "HasSale", label: "Sales", pends: true, checkEvery: HOUR },
	AffiliateSale: {
		type: "AffiliateSale",
		has: "HasAffiliateSale",
		label: "Commissions",
		checkEvery: 6 * HOUR,
	},
	GroupPayout: {
		type: "GroupPayout",
		has: "HasGroupPayout",
		label: "Community payouts",
		pends: true,
		checkEvery: 6 * HOUR,
	},
	EngagementPayout: {
		type: "EngagementPayout",
		has: "HasEngagementPayout",
		label: "Creator Rewards daily engagement",
		checkEvery: 6 * HOUR,
	},
	GroupEngagementPayout: {
		type: "GroupEngagementPayout",
		has: "HasGroupEngagementPayout",
		label: "Community Creator Rewards",
		checkEvery: 6 * HOUR,
	},
	AffiliatePayout: {
		type: "AffiliatePayout",
		has: "HasAffiliatePayout",
		label: "Creator Rewards audience expansion",
		checkEvery: 6 * HOUR,
	},
	CreatorRewardsPayout: {
		type: "CreatorRewardsPayout",
		has: "HasCreatorRewardsPayout",
		label: "Creator Rewards",
		checkEvery: 6 * HOUR,
	},
	AdsRevsharePayout: {
		type: "AdsRevsharePayout",
		has: "HasAdsRevsharePayout",
		label: "Immersive ads payouts",
		checkEvery: 6 * HOUR,
	},
	GroupAdsRevsharePayout: {
		type: "GroupAdsRevsharePayout",
		has: "HasGroupAdsRevsharePayout",
		label: "Immersive ads payouts from communities",
		checkEvery: 6 * HOUR,
	},
	SubscriptionsRevsharePayout: {
		type: "SubscriptionsRevsharePayout",
		has: "HasSubscriptionsRevsharePayout",
		label: "Subscription payouts",
		checkEvery: 6 * HOUR,
	},
	GroupSubscriptionsRevsharePayout: {
		type: "GroupSubscriptionsRevsharePayout",
		has: "HasGroupSubscriptionsRevsharePayout",
		label: "Community subscription payouts",
		checkEvery: 6 * HOUR,
	},
	PrivateServerEngagementPayout: {
		type: "PrivateServerEngagementPayout",
		has: "HasPrivateServerEngagementPayout",
		label: "Private server engagement payouts",
		checkEvery: 6 * HOUR,
	},
	SubscriptionReferralPayout: {
		type: "SubscriptionReferralPayout",
		has: "HasSubscriptionReferralPayout",
		label: "Referral payouts",
		checkEvery: 6 * HOUR,
	},
	PublishingAdvanceRebates: {
		type: "PublishingAdvanceRebates",
		has: "HasPublishingAdvanceRebates",
		label: "Publishing advance rebates",
		checkEvery: DAY,
	},
	LicensingPayment: {
		type: "LicensingPayment",
		has: "HasLicensingPayment",
		label: "Licensing payments",
		checkEvery: DAY,
	},
	TradeRobuxEarned: {
		type: "TradeRobux",
		has: "HasTradeRobux",
		label: "Earnings from trades",
		checkEvery: DAY,
	},
	CurrencyTransfer: {
		type: "CurrencyTransfer",
		has: "HasTransfer",
		label: "Robux transfers received",
		received: true,
		checkEvery: 6 * HOUR,
	},
	RobloxSelectTransfer: {
		type: "RobloxSelectTransfer",
		has: "HasRobloxSelectTransfer",
		label: "Roblox Select",
		received: true,
		checkEvery: DAY,
	},
} satisfies Record<string, EarnSource>

export type EarnKind = keyof typeof EARN_SOURCES
export const EARN_KINDS = Object.keys(EARN_SOURCES) as EarnKind[]

const sourceOf = (kind: EarnKind): EarnSource => EARN_SOURCES[kind]

export const isEarnKind = (kind: string): kind is EarnKind => Object.hasOwn(EARN_SOURCES, kind)

/** Earned is everything but Robux others gave, which Total Earned shows apart. */
export const isEarned = (record: SpendRecord): boolean =>
	isEarnKind(record.kind) && !sourceOf(record.kind).received

export const isReceived = (record: SpendRecord): boolean =>
	isEarnKind(record.kind) && !!sourceOf(record.kind).received

export const isSale = (record: SpendRecord): boolean =>
	record.kind === "Sale" || record.kind === "AffiliateSale"

export const PENDING_KINDS = EARN_KINDS.filter((kind) => sourceOf(kind).pends)

/** The kinds transaction-types says the history has; null for an answer that isn't one. */
export const parseEarnTypes = (json: unknown): EarnKind[] | null => {
	if (typeof json !== "object" || json === null || Array.isArray(json)) {
		return null
	}

	const flags = json as Record<string, unknown>
	return EARN_KINDS.filter((kind) => flags[sourceOf(kind).has] === true)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value)

const idOf = (value: unknown): number | undefined => {
	const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value
	return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : undefined
}

const textOf = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value : undefined

// Roblox's senderTargetType for a person, rather than a community.
const TARGET_USER = 1

/** The agent is who paid: the buyer of a sale, or the community paying out. */
export const parseEarning = (raw: unknown, kind: EarnKind, userId: number): SpendRecord | null => {
	if (!isRecord(raw) || !isRecord(raw["currency"])) {
		return null
	}

	const id = textOf(raw["purchaseToken"]) ?? textOf(raw["idHash"])
	const at = typeof raw["created"] === "string" ? Date.parse(raw["created"]) : Number.NaN
	const amount = raw["currency"]["amount"]

	if (!id || !Number.isFinite(at) || typeof amount !== "number" || !(amount > 0)) {
		return null
	}

	const agent = isRecord(raw["agent"]) ? raw["agent"] : null
	const details = isRecord(raw["details"]) ? raw["details"] : null
	const place = details && isRecord(details["place"]) ? details["place"] : null

	// A transfer's agent is Roblox itself; the sender is in its details.
	const transfer = kind === "CurrencyTransfer" && details
	// A refund comes back from whoever it was meant for.
	const refund = transfer && details["transferRole"] === "SenderRefund"
	const side = refund ? "receiver" : "sender"
	const creatorId = transfer ? idOf(details[`${side}TargetId`]) : idOf(agent?.["id"])
	const creatorType = transfer
		? details[`${side}TargetType`] === TARGET_USER
			? "User"
			: "Group"
		: agent?.["type"] === "User" || agent?.["type"] === "Group"
			? agent["type"]
			: undefined
	const creatorName = transfer ? textOf(details["counterPartyName"]) : textOf(agent?.["name"])

	const optional = {
		itemId: transfer ? undefined : idOf(details?.["id"]),
		itemName: transfer ? undefined : textOf(details?.["name"]),
		itemType: transfer ? undefined : textOf(details?.["type"]),
		creatorId: creatorType && creatorId,
		creatorType: creatorId && creatorType,
		creatorName: creatorId && creatorType ? creatorName : undefined,
		universeId: idOf(place?.["universeId"]),
		placeId: idOf(place?.["placeId"]),
		gameName: textOf(place?.["name"]),
		transferId: transfer ? textOf(details["transferRequestId"]) : undefined,
		refund: refund || undefined,
	}

	return {
		userId,
		id,
		kind,
		at,
		robux: amount,
		...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
	}
}

export interface SourceTotal extends Total {
	key: string
	label: string
}

/** Sales split by what was sold, then each other kind on its own. */
export const bySource = (records: readonly SpendRecord[]): SourceTotal[] => {
	const sources = new Map<string, SourceTotal>()

	for (const record of records) {
		if (!isEarnKind(record.kind)) {
			continue
		}

		const byType = record.kind === "Sale"
		const key = byType ? `Sale:${record.itemType ?? "Other"}` : record.kind
		const label = byType
			? record.itemType
				? `${itemTypeLabel(record.itemType)} sales`
				: "Other sales"
			: sourceOf(record.kind).label
		const entry = sources.get(key) ?? { key, label, robux: 0, count: 0 }
		entry.robux += record.robux
		entry.count++
		sources.set(key, entry)
	}

	return [...sources.values()].toSorted((a, b) => b.robux - a.robux)
}

export const itemKey = (type: string, id: number): string => `${type}:${id}`

export const byItem = (records: readonly SpendRecord[]): GroupTotal[] =>
	groupBy(records, (record) =>
		record.itemId && record.itemType
			? {
					key: itemKey(record.itemType, record.itemId),
					id: record.itemId,
					itemType: record.itemType,
					name: record.itemName ?? `${itemTypeLabel(record.itemType)} ${record.itemId}`,
					...(record.placeId ? { placeId: record.placeId } : {}),
				}
			: null,
	)

// The lists are of sales only, so each entry's count is a count of sales.
export const byBuyer = (records: readonly SpendRecord[]): GroupTotal[] => byCreator(records.filter(isSale))

export const bySaleExperience = (records: readonly SpendRecord[]): GroupTotal[] =>
	byExperience(records.filter(isSale))

/** A community paying you out, which Roblox names as the payout's agent. */
export const isGroupPayout = (record: SpendRecord): boolean =>
	record.kind === "GroupPayout" && record.creatorType === "Group" && !!record.creatorId

/** The communities that paid you, each with what they paid. */
export const byPayer = (records: readonly SpendRecord[]): GroupTotal[] =>
	byCreator(records.filter(isGroupPayout))

export const kindLabel = (kind: string): string | undefined =>
	isEarnKind(kind) ? sourceOf(kind).label : undefined

export type RevenueList = "item" | "experience" | "buyer" | "community"

/** Whether a record belongs to an entry of a list, by the entry's key. */
export const isIn = (record: SpendRecord, list: RevenueList, key: string): boolean => {
	if (list === "community") {
		return isGroupPayout(record) && `${record.creatorType}:${record.creatorId}` === key
	}

	if (!isSale(record)) {
		return false
	}

	if (list === "item") {
		return !!record.itemType && !!record.itemId && itemKey(record.itemType, record.itemId) === key
	}

	if (list === "experience") {
		return String(record.universeId) === key
	}

	return !!record.creatorType && !!record.creatorId && `${record.creatorType}:${record.creatorId}` === key
}

export interface Hold {
	/** Longest a still pending one had waited. */
	min: number
	/** Shortest one that waited longer than that and was released, or null if none was. */
	max: number | null
}

export interface Observation {
	age: number
	pending: boolean
}

/** Roblox doesn't say when pending Robux are released, so it's worked out from what it has released. */
export const holdFrom = (seen: readonly Observation[]): Hold | null => {
	let min = -1

	for (const entry of seen) {
		if (entry.pending && entry.age > min) {
			min = entry.age
		}
	}

	if (min < 0) {
		return null
	}

	// Some sales are never held, so released ones younger than a pending one say nothing.
	let max: number | null = null

	for (const entry of seen) {
		if (!entry.pending && entry.age > min && (max === null || entry.age < max)) {
			max = entry.age
		}
	}

	return { min, max }
}

/** Narrows the last bounds with new ones, unless they disagree, as when Roblox changes the wait. */
export const mergeHold = (last: Hold | null | undefined, next: Hold | null): Hold | null => {
	if (!next || !last) {
		return next ?? last ?? null
	}

	const min = Math.max(last.min, next.min)
	const max = last.max === null ? next.max : next.max === null ? last.max : Math.min(last.max, next.max)

	return max === null || max > min ? { min, max } : next
}

/** Between the two bounds, when both are known. */
export const holdEstimate = (hold: Hold | null | undefined): number | null =>
	hold && hold.max !== null ? (hold.min + hold.max) / 2 : null

export interface PendingEntry {
	at: number
	robux: number
}

export interface PendingPage {
	pending: PendingEntry[]
	seen: Observation[]
}

/** One page of the newest transactions of a kind that pends, as read at readAt. */
export const readPendingPage = (data: readonly unknown[], kind: EarnKind, readAt: number): PendingPage => {
	const page: PendingPage = { pending: [], seen: [] }

	for (const raw of data) {
		const record = parseEarning(raw, kind, 0)

		if (record) {
			const pending = isRecord(raw) && raw["isPending"] === true
			page.seen.push({ age: readAt - record.at, pending })

			if (pending) {
				page.pending.push({ at: record.at, robux: record.robux })
			}
		}
	}

	return page
}

export interface PendingSoon {
	/** Robux pending in all, as last read. */
	pending: number
	/** Robux expected to be released within the window. */
	robux: number
	count: number
	/** When the first and last of those are expected. */
	first: number | null
	last: number | null
	/** When the first of all of them is expected, even past the window. */
	next: number | null
	/** The wait worked out, or null if there isn't enough history to tell. */
	hold: number | null
}

export const PENDING_WINDOW = DAY

export const pendingSoon = (
	entries: readonly PendingEntry[],
	hold: Hold | null | undefined,
	now: number,
	within = PENDING_WINDOW,
): PendingSoon => {
	const estimate = holdEstimate(hold)
	const result: PendingSoon = {
		pending: 0,
		robux: 0,
		count: 0,
		first: null,
		last: null,
		next: null,
		hold: estimate,
	}

	for (const entry of entries) {
		// Older than any wait seen: released since it was read.
		if (hold?.max != null && now - entry.at >= hold.max) {
			continue
		}

		result.pending += entry.robux

		if (estimate === null) {
			continue
		}

		const releaseAt = entry.at + estimate
		result.next = Math.min(result.next ?? releaseAt, releaseAt)

		if (releaseAt <= now + within) {
			result.robux += entry.robux
			result.count++
			result.first = Math.min(result.first ?? releaseAt, releaseAt)
			result.last = Math.max(result.last ?? releaseAt, releaseAt)
		}
	}

	return result
}
