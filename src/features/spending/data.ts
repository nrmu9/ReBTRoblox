import type { StorageKey } from "@/platform/extensionStorage"
import type { EarnKind } from "@/features/spending/earnData"
import type { MovedKind } from "@/features/spending/moveData"
import { must } from "@/util"

// No browser APIs here, so it can be unit tested on its own.

/** Roblox's transaction type names; only Purchase is spending, the rest feed Total Spent. */
export const SPEND_KINDS = ["Purchase", "CurrencyPurchase", "PremiumStipend", "TradeRobux"] as const
export type SpendKind = (typeof SPEND_KINDS)[number]

export interface SpendRecord {
	userId: number
	/** Roblox's purchase token, or the transaction's hash when it has none. */
	id: string
	kind: SpendKind | EarnKind | MovedKind
	/** Epoch ms. */
	at: number
	/** Robux spent, received, or for moved kinds sent; the kind says which. Never negative. */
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
	/** A Robux transfer's id, which a refund shares with the send it gives back. */
	transferId?: string
	/** Robux given back from a transfer of yours that didn't go through. */
	refund?: true
}

/** Each refund taken off the send it gives back, for totals; the balance keeps both, as Roblox counts each on its own day. */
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
	/** Your whole purchase history has been read once. */
	complete: boolean
	/** Roblox stopped paging before the end of your history. */
	reachedLimit: boolean
	purchases: number
	/** The same for what you earned. */
	earningsComplete: boolean
	earningsReachedLimit: boolean
	sales: number
	at: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value)

const idOf = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined

const textOf = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value : undefined

// Only negative amounts count here; a positive one is Robux coming back.
const SPENT_KINDS: ReadonlySet<SpendKind> = new Set(["Purchase", "TradeRobux"])

export const parseTransaction = (raw: unknown, kind: SpendKind, userId: number): SpendRecord | null => {
	if (!isRecord(raw) || !isRecord(raw["currency"])) {
		return null
	}

	const id = textOf(raw["purchaseToken"]) ?? textOf(raw["idHash"])
	const at = typeof raw["created"] === "string" ? Date.parse(raw["created"]) : Number.NaN
	const amount = raw["currency"]["amount"]

	if (!id || !Number.isFinite(at) || typeof amount !== "number" || !Number.isFinite(amount)) {
		return null
	}

	if (SPENT_KINDS.has(kind) ? amount >= 0 : amount <= 0) {
		return null
	}

	const agent = isRecord(raw["agent"]) ? raw["agent"] : null
	const details = isRecord(raw["details"]) ? raw["details"] : null
	const place = details && isRecord(details["place"]) ? details["place"] : null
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
		...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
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

/** What the Robux went on, the biggest first, with the same item bought again counted together. */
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

export interface GroupTotal extends Total {
	/** "User:123" or "Group:123" for a creator, the universe id for an experience. */
	key: string
	id: number
	type?: "User" | "Group"
	name: string
	placeId?: number
	itemType?: string
	last: number
}

/** Newest first, without sorting a history that is already oldest first. */
export const newestFirst = (records: readonly SpendRecord[]): SpendRecord[] => {
	for (let i = 1; i < records.length; i++) {
		if (records[i - 1]!.at > records[i]!.at) {
			return records.toSorted((a, b) => b.at - a.at)
		}
	}

	return records.toReversed()
}

export const groupBy = (
	records: readonly SpendRecord[],
	describe: (record: SpendRecord) => Omit<GroupTotal, "robux" | "count" | "last"> | null,
): GroupTotal[] => {
	const groups = new Map<string, GroupTotal>()

	// Newest first, so each group keeps the name it has now.
	for (const record of newestFirst(records)) {
		const description = describe(record)

		if (!description) {
			continue
		}

		const entry = groups.get(description.key) ?? { ...description, robux: 0, count: 0, last: record.at }
		entry.robux += record.robux
		entry.count++
		groups.set(description.key, entry)
	}

	return [...groups.values()].toSorted((a, b) => b.robux - a.robux || b.count - a.count || b.last - a.last)
}

export const creatorKey = (type: string, id: number): string => `${type}:${id}`

export const byCreator = (records: readonly SpendRecord[]): GroupTotal[] =>
	groupBy(records, (record) =>
		record.creatorId && record.creatorType
			? {
					key: creatorKey(record.creatorType, record.creatorId),
					id: record.creatorId,
					type: record.creatorType,
					name: record.creatorName ?? `${record.creatorType} ${record.creatorId}`,
				}
			: null,
	)

export const byExperience = (records: readonly SpendRecord[]): GroupTotal[] =>
	groupBy(records, (record) =>
		record.universeId
			? {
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

/** At today's prices: Roblox's history keeps how many Robux each gave, not what was paid. */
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
		// Roblox often lists no Premium plans; a plan costs about what its Robux package does.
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
