import type { StorageKey } from "@/platform/extensionStorage"
import type { EarnKind } from "@/features/spending/earnData"
import type { MovedKind } from "@/features/spending/moveData"
import { must } from "@/util"
import { definedOnly, idOf, isRecord, readTransaction, textOf } from "@/features/spending/transaction"
import { creatorKey } from "@/api/enums"

// No browser APIs here, so it can be unit tested.

/** Roblox's transaction type names. Only Purchase is spending. The rest feed Total Spent. */
export const SPEND_KINDS = ["Purchase", "CurrencyPurchase", "PremiumStipend", "TradeRobux"] as const
export type SpendKind = (typeof SPEND_KINDS)[number]

export interface SpendRecord {
	userId: number
	/** Roblox's purchase token, or the transaction's hash when it has none. */
	id: string
	kind: SpendKind | EarnKind | MovedKind
	/** Epoch ms. */
	at: number
	/** Never negative. The kind says whether the Robux were spent, received or sent. */
	robux: number
	itemId?: number
	itemName?: string
	/** GamePass, Asset, DeveloperProduct, PrivateServer and so on. */
	itemType?: string
	creatorId?: number
	creatorType?: "User" | "Group"
	creatorName?: string
	universeId?: number
	placeId?: number
	gameName?: string
	/** A Robux transfer's id. A refund shares it with the send it gives back. */
	transferId?: string
	/** Robux given back from a transfer of yours that didn't go through. */
	refund?: true
}

/** Takes each refund off the send it gives back, for totals. The balance keeps both, as Roblox counts each on its own day. */
export const netRefunds = (records: readonly SpendRecord[]): readonly SpendRecord[] => {
	const given = new Map<string, number>()

	for (const record of records) {
		if (record.refund && record.transferId) {
			given.set(record.transferId, (given.get(record.transferId) ?? 0) + record.robux)
		}
	}

	if (!records.some((record) => record.refund)) {
		return records
	}

	return records.flatMap((record) => {
		if (record.refund) {
			return []
		}

		const back =
			record.kind === "CurrencyTransferSent" && record.transferId ? given.get(record.transferId) : 0
		const left = record.robux - (back ?? 0)
		return left > 0 ? [left === record.robux ? record : { ...record, robux: left }] : []
	})
}

export const SCAN_STATUS_KEY = "spendingScan" satisfies StorageKey

export interface ScanStatus {
	userId: number
	scanning: boolean
	/** The whole purchase history has been read once. */
	complete: boolean
	/** Roblox stopped paging before the end of the history. */
	reachedLimit: boolean
	purchases: number
	earningsComplete: boolean
	earningsReachedLimit: boolean
	sales: number
	at: number
}

// Only negative amounts count here. A positive one is Robux coming back.
const SPENT_KINDS: ReadonlySet<SpendKind> = new Set(["Purchase", "TradeRobux"])

export const parseTransaction = (raw: unknown, kind: SpendKind, userId: number): SpendRecord | null => {
	const base = readTransaction(raw)

	if (!base || (SPENT_KINDS.has(kind) ? base.amount >= 0 : base.amount <= 0)) {
		return null
	}

	const { id, at, amount, agent, details, place } = base
	const creatorId = idOf(agent?.["id"])
	const creatorType = agent?.["type"] === "User" || agent?.["type"] === "Group" ? agent["type"] : undefined

	const optional = {
		itemId: idOf(details?.["id"]),
		itemName: textOf(details?.["name"]),
		itemType: textOf(details?.["type"]),
		creatorId: creatorType && creatorId,
		creatorType: creatorId && creatorType,
		creatorName: creatorId && creatorType ? textOf(agent?.["name"]) : undefined,
		universeId: idOf(place?.["universeId"]),
		placeId: idOf(place?.["placeId"]),
		gameName: textOf(place?.["name"]),
	}

	return {
		userId,
		id,
		kind,
		at,
		robux: Math.abs(amount),
		...definedOnly(optional),
	}
}

export interface Total {
	robux: number
	count: number
}

export const totalOf = (records: readonly SpendRecord[]): Total => ({
	robux: records.reduce((sum, record) => sum + record.robux, 0),
	count: records.length,
})

export interface ItemTotal extends Total {
	name: string
}

/** Biggest first, with repeat purchases of an item counted together. */
export const topItemsOf = (records: readonly SpendRecord[], limit: number): ItemTotal[] => {
	const items = new Map<string, ItemTotal>()

	for (const record of records) {
		const name = record.itemName || "Unknown item"
		const item = items.get(name) ?? { name, robux: 0, count: 0 }
		item.robux += record.robux
		item.count++
		items.set(name, item)
	}

	return [...items.values()].toSorted((a, b) => b.robux - a.robux).slice(0, limit)
}

/** A local month as "2025-03", which sorts in time order. */
export const monthKey = (at: number): string => {
	const date = new Date(at)
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

/** The local start and end of a month key, or of a year given as "2025". */
export const periodRange = (period: string): { from: number; to: number } => {
	const [year = NaN, month] = period.split("-").map(Number)

	if (month) {
		return { from: new Date(year, month - 1, 1).getTime(), to: new Date(year, month, 1).getTime() }
	}

	return { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() }
}

export interface MonthTotal extends Total {
	month: string
}

export const byMonth = (records: readonly SpendRecord[]): MonthTotal[] => {
	const months = new Map<string, MonthTotal>()

	for (const record of records) {
		const month = monthKey(record.at)
		const entry = months.get(month) ?? { month, robux: 0, count: 0 }
		entry.robux += record.robux
		entry.count++
		months.set(month, entry)
	}

	return [...months.values()].toSorted((a, b) => (a.month < b.month ? -1 : 1))
}

export const monthsOfYear = (months: readonly MonthTotal[], year: number): MonthTotal[] =>
	Array.from({ length: 12 }, (_, index) => {
		const month = `${year}-${String(index + 1).padStart(2, "0")}`
		return months.find((entry) => entry.month === month) ?? { month, robux: 0, count: 0 }
	})

export interface YearTotal extends Total {
	year: number
}

export const byYear = (months: readonly MonthTotal[], lastYear: number): YearTotal[] => {
	if (!months.length) {
		return []
	}

	const first = Number(must(months[0], "month").month.slice(0, 4))
	const years: YearTotal[] = []

	for (let year = first; year <= Math.max(first, lastYear); year++) {
		const prefix = `${year}-`
		const inYear = months.filter((entry) => entry.month.startsWith(prefix))
		years.push({
			year,
			robux: inYear.reduce((sum, entry) => sum + entry.robux, 0),
			count: inYear.reduce((sum, entry) => sum + entry.count, 0),
		})
	}

	return years
}

/** What a group of records shares, as much as is needed to link and picture it. */
export type GroupSubject =
	| { list: "creator"; id: number; type: "User" | "Group" }
	| { list: "experience"; id: number; placeId?: number }
	| { list: "item"; id: number; itemType: string; placeId?: number }

/** `key` is "User:123" or "Group:123" for a creator, the universe id for an experience. */
type GroupName = { key: string; name: string }

export type GroupTotal<S extends GroupSubject = GroupSubject> = S & GroupName & Total & { last: number }

export type CreatorGroup = GroupTotal<Extract<GroupSubject, { list: "creator" }>>
export type ExperienceGroup = GroupTotal<Extract<GroupSubject, { list: "experience" }>>
export type ItemGroup = GroupTotal<Extract<GroupSubject, { list: "item" }>>

/** Reverses a history that is already oldest first instead of sorting it. */
export const newestFirst = (records: readonly SpendRecord[]): SpendRecord[] => {
	for (let i = 1; i < records.length; i++) {
		if (records[i - 1]!.at > records[i]!.at) {
			return records.toSorted((a, b) => b.at - a.at)
		}
	}

	return records.toReversed()
}

export const groupBy = <S extends GroupSubject>(
	records: readonly SpendRecord[],
	describe: (record: SpendRecord) => (S & GroupName) | null,
): GroupTotal<S>[] => {
	const groups = new Map<string, GroupTotal<S>>()

	// Newest first, so each group keeps the name it has now.
	for (const record of newestFirst(records)) {
		const description = describe(record)

		if (!description) {
			continue
		}

		const entry =
			groups.get(description.key) ??
			Object.assign({}, description, { robux: 0, count: 0, last: record.at })
		entry.robux += record.robux
		entry.count++
		groups.set(description.key, entry)
	}

	return [...groups.values()].toSorted((a, b) => b.robux - a.robux || b.count - a.count || b.last - a.last)
}

export { creatorKey }

export const byCreator = (records: readonly SpendRecord[]): CreatorGroup[] =>
	groupBy(records, (record) =>
		record.creatorId && record.creatorType
			? {
					list: "creator",
					key: creatorKey(record.creatorType, record.creatorId),
					id: record.creatorId,
					type: record.creatorType,
					name: record.creatorName ?? `${record.creatorType} ${record.creatorId}`,
				}
			: null,
	)

export const byExperience = (records: readonly SpendRecord[]): ExperienceGroup[] =>
	groupBy(records, (record) =>
		record.universeId
			? {
					list: "experience",
					key: String(record.universeId),
					id: record.universeId,
					name: record.gameName ?? `Experience ${record.universeId}`,
					...(record.placeId ? { placeId: record.placeId } : {}),
				}
			: null,
	)

export interface TypeTotal extends Total {
	type: string
}

export const byItemType = (records: readonly SpendRecord[]): TypeTotal[] => {
	const types = new Map<string, TypeTotal>()

	for (const record of records) {
		const type = record.itemType ?? "Other"
		const entry = types.get(type) ?? { type, robux: 0, count: 0 }
		entry.robux += record.robux
		entry.count++
		types.set(type, entry)
	}

	return [...types.values()].toSorted((a, b) => b.robux - a.robux)
}

/** "GamePass" as "Game Pass". */
export const itemTypeLabel = (type: string): string =>
	type === "Other" ? "Other" : type.replace(/([a-z])([A-Z])/g, "$1 $2")

export const inRange = (records: readonly SpendRecord[], from?: number, to?: number): SpendRecord[] =>
	records.filter(
		(record) => (from === undefined || record.at >= from) && (to === undefined || record.at < to),
	)

export interface RobuxPrices {
	currency: string
	/** Package prices, by how many Robux they give. */
	packages: Map<number, number>
	/** Premium plan prices, by how many Robux they give each month. */
	premium: Map<number, number>
}

/** Reads premiumfeatures.roblox.com/v1/products. */
export const parsePrices = (json: unknown): RobuxPrices | null => {
	const products = isRecord(json) && Array.isArray(json["products"]) ? json["products"] : null

	if (!products) {
		return null
	}

	const prices: RobuxPrices = { currency: "", packages: new Map(), premium: new Map() }

	for (const product of products) {
		const price = isRecord(product) && isRecord(product["price"]) ? product["price"] : null
		const amount = price?.["amount"]
		const robux = isRecord(product) ? product["robuxAmount"] : null
		const currency =
			price && isRecord(price["currency"]) ? textOf(price["currency"]["currencyCode"]) : undefined

		if (typeof amount !== "number" || !(amount > 0) || typeof robux !== "number" || !(robux > 0)) {
			continue
		}

		prices.currency ||= currency ?? ""
		const list =
			isRecord(product) && product["premiumFeatureTypeName"] === "Subscription"
				? prices.premium
				: prices.packages
		list.set(robux, amount)
	}

	return prices.currency && prices.packages.size ? prices : null
}

// Further than this from every package, it was bought some other way or at old prices.
const NEAREST_WITHIN = 0.25

/** Falls back to the nearest package, as bonus Robux and past package sizes differ a little. */
export const priceOf = (robux: number, prices: ReadonlyMap<number, number>): number | null => {
	const exact = prices.get(robux)

	if (exact !== undefined) {
		return exact
	}

	let best: number | null = null
	let bestDiff = Infinity

	for (const [size, price] of prices) {
		const diff = Math.abs(size - robux)

		if (diff < bestDiff && diff <= size * NEAREST_WITHIN) {
			best = price
			bestDiff = diff
		}
	}

	return best
}

export interface MoneyLine extends Total {
	kind: "CurrencyPurchase" | "PremiumStipend"
	/** Robux in each, for a package or a month of Premium. */
	each: number
	/** Today's price of all of them. */
	price: number | null
}

export interface MoneyEstimate {
	currency: string
	total: number
	lines: MoneyLine[]
	/** Robux bought that no price was found for. */
	unpriced: number
}

/** Uses today's prices, as Roblox's history keeps how many Robux each gave and not what was paid. */
export const estimateMoney = (records: readonly SpendRecord[], prices: RobuxPrices): MoneyEstimate => {
	const lines = new Map<string, MoneyLine>()

	for (const record of records) {
		if (record.kind !== "CurrencyPurchase" && record.kind !== "PremiumStipend") {
			continue
		}

		const key = `${record.kind}:${record.robux}`
		const line = lines.get(key) ?? {
			kind: record.kind,
			each: record.robux,
			robux: 0,
			count: 0,
			price: null,
		}
		line.robux += record.robux
		line.count++
		lines.set(key, line)
	}

	let total = 0
	let unpriced = 0

	for (const line of lines.values()) {
		// Roblox often lists no Premium plans. A plan costs about what its Robux package does.
		const each =
			(line.kind === "PremiumStipend" ? priceOf(line.each, prices.premium) : null) ??
			priceOf(line.each, prices.packages)
		line.price = each === null ? null : each * line.count

		if (line.price === null) {
			unpriced += line.robux
		} else {
			total += line.price
		}
	}

	return {
		currency: prices.currency,
		total,
		lines: [...lines.values()].toSorted((a, b) =>
			a.kind === b.kind ? b.each - a.each : a.kind < b.kind ? -1 : 1,
		),
		unpriced,
	}
}
