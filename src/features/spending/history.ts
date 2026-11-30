import {
	byCreator,
	byExperience,
	byItemType,
	itemTypeLabel,
	monthKey,
	totalOf,
	type GroupTotal,
	type SpendRecord,
	type Total,
	type TypeTotal,
} from "@/features/spending/data"
import {
	byItem,
	bySource,
	isEarnKind,
	isReceived,
	isSale,
	type PendingEntry,
	type SourceTotal,
} from "@/features/spending/earnData"
import { DAYS_IN_YEAR, HOURS, WEEKDAYS, dayIndex, type MonthFlow } from "@/features/spending/insightsDates"
import { MOVED_LABELS, isMovedKind, isMovedOut } from "@/features/spending/moveData"

export {
	DAYS_IN_YEAR,
	HOURS,
	WEEKDAYS,
	dayIndex,
	robuxIn,
	type MonthFlow,
} from "@/features/spending/insightsDates"

// The Insights tab's numbers. No browser APIs here, so it can be unit tested on its own.

export type InsightsRange = { type: "last12" } | { type: "all" } | { type: "year"; year: number }

/** Which way a transaction moved Robux, and why. */
export type Flow = "spent" | "bought" | "premium" | "earned" | "received" | "out"

export const flowOf = (record: SpendRecord): Flow => {
	if (isMovedKind(record.kind)) {
		return isMovedOut(record) ? "out" : "received"
	}

	switch (record.kind) {
		case "Purchase":
		case "TradeRobux":
			return "spent"
		case "CurrencyPurchase":
			return "bought"
		case "PremiumStipend":
			return "premium"
		default:
			return isReceived(record) ? "received" : "earned"
	}
}

/** What a transaction did to the balance. */
export const netOf = (record: SpendRecord): number => (isOutflow(record) ? -record.robux : record.robux)

/** Robux that left the account, bought with or not. */
export const isOutflow = (record: SpendRecord): boolean => {
	const flow = flowOf(record)
	return flow === "spent" || flow === "out"
}

export const isPurchase = (record: SpendRecord): boolean => record.kind === "Purchase"

/** Local midnight, which isn't always 24 hours after the last one. */
export const dayStart = (at: number): number => {
	const date = new Date(at)
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export interface ResolvedRange {
	from: number
	to: number
	/** Every local month in it, as "2025-03", up to this one. */
	months: string[]
}

export const resolveRange = (range: InsightsRange, now: number, first: number | null): ResolvedRange => {
	const today = new Date(now)
	const year = today.getFullYear()
	const month = today.getMonth()
	const end = new Date(year, month + 1, 1).getTime()
	let from: number
	let to = end

	if (range.type === "last12") {
		from = new Date(year, month - 11, 1).getTime()
	} else if (range.type === "year") {
		from = new Date(range.year, 0, 1).getTime()
		to = Math.min(new Date(range.year + 1, 0, 1).getTime(), end)
	} else {
		const start = new Date(first ?? now)
		from = new Date(start.getFullYear(), start.getMonth(), 1).getTime()
	}

	const months: string[] = []
	const cursor = new Date(from)

	while (cursor.getTime() < to) {
		months.push(monthKey(cursor.getTime()))
		cursor.setMonth(cursor.getMonth() + 1)
	}

	return { from, to, months }
}

/** Each month given, in order, with nothing in it as zero. */
export const monthlyFlow = (records: readonly SpendRecord[], months: readonly string[]): MonthFlow[] => {
	const flows = new Map(
		months.map((month) => [
			month,
			{ month, spent: 0, purchases: 0, bought: 0, premium: 0, earned: 0, received: 0, out: 0 },
		]),
	)

	for (const record of records) {
		const flow = flows.get(monthKey(record.at))

		if (flow) {
			flow[flowOf(record)] += record.robux
			flow.purchases += isPurchase(record) ? 1 : 0
		}
	}

	return [...flows.values()]
}

export interface BalancePoint {
	/** The local day's start. */
	at: number
	/** The balance at the end of that day. */
	robux: number
}

export interface BalanceHistory {
	/** Oldest first, one per day anything changed, and today last. */
	points: BalancePoint[]
	/** Before the first day shown. */
	opening: number
	lowest: number
}

const pendingKey = (at: number, robux: number) => `${at}:${robux}`

/**
 * Walked back from the balance now, undoing each transaction. Sales still pending aren't in the
 * balance yet, so they're skipped; records older than since are left out, as the history before
 * it is known to be missing some.
 */
export const balanceHistory = (
	records: readonly SpendRecord[],
	balance: number,
	now: number,
	{ since = -Infinity, pending = [] }: { since?: number; pending?: readonly PendingEntry[] } = {},
): BalanceHistory => {
	const unreleased = new Map<string, number>()

	for (const entry of pending) {
		const key = pendingKey(entry.at, entry.robux)
		unreleased.set(key, (unreleased.get(key) ?? 0) + 1)
	}

	const points: BalancePoint[] = [{ at: dayStart(now), robux: balance }]
	let robux = balance
	let lowest = balance

	for (let index = records.length - 1; index >= 0; index--) {
		const record = records[index]!

		if (record.at < since) {
			break
		}

		const key = pendingKey(record.at, record.robux)
		const left = unreleased.get(key) ?? 0

		if (left > 0 && isEarnKind(record.kind)) {
			unreleased.set(key, left - 1)
			continue
		}

		const day = dayStart(record.at)

		if (points.at(-1)!.at !== day) {
			points.push({ at: day, robux })
		}

		robux -= netOf(record)
		lowest = Math.min(lowest, robux)
	}

	return { points: points.toReversed(), opening: robux, lowest }
}

export interface YearCurve {
	year: number
	/** Robux spent from 1 January to the end of each day, by dayIndex. */
	days: number[]
	/** The last day that has happened yet. */
	through: number
}

export const cumulativeYear = (purchases: readonly SpendRecord[], year: number, now: number): YearCurve => {
	const days = Array.from({ length: DAYS_IN_YEAR }, () => 0)

	for (const record of purchases) {
		if (new Date(record.at).getFullYear() === year) {
			days[dayIndex(record.at)]! += record.robux
		}
	}

	for (let index = 1; index < DAYS_IN_YEAR; index++) {
		days[index]! += days[index - 1]!
	}

	const current = new Date(now).getFullYear()
	const through = year < current ? DAYS_IN_YEAR - 1 : year === current ? dayIndex(now) : -1
	return { year, days, through }
}

export interface YearCompare {
	current: YearCurve
	previous: YearCurve
	/** Both years up to the same date: today's, or the year's end for a past year. */
	robux: number
	previousRobux: number
}

export const compareYears = (purchases: readonly SpendRecord[], year: number, now: number): YearCompare => {
	const current = cumulativeYear(purchases, year, now)
	const previous = cumulativeYear(purchases, year - 1, now)
	const through = Math.max(current.through, 0)

	return {
		current,
		previous,
		robux: current.through < 0 ? 0 : current.days[through]!,
		previousRobux: previous.days[through]!,
	}
}

export interface Moment {
	at: number
	robux: number
	name: string
	detail?: string
}

const momentOf = (record: SpendRecord): Moment => {
	const detail = record.gameName ?? record.creatorName
	return {
		at: record.at,
		robux: record.robux,
		name: record.itemName ?? "Unknown item",
		...(detail && { detail }),
	}
}

export interface Highlights {
	spent: Total
	perMonth: number
	perPurchase: number
	biggest: Moment | null
	biggestDay: { at: number; robux: number; count: number } | null
	busiestMonth: { month: string; robux: number; count: number } | null
}

export const highlightsOf = (purchases: readonly SpendRecord[], months: readonly MonthFlow[]): Highlights => {
	const spent = totalOf(purchases)
	let biggest: SpendRecord | null = null
	const days = new Map<number, { at: number; robux: number; count: number }>()

	for (const record of purchases) {
		if (!biggest || record.robux > biggest.robux) {
			biggest = record
		}

		const at = dayStart(record.at)
		const day = days.get(at) ?? { at, robux: 0, count: 0 }
		day.robux += record.robux
		day.count++
		days.set(at, day)
	}

	let biggestDay: Highlights["biggestDay"] = null

	for (const day of days.values()) {
		if (!biggestDay || day.robux > biggestDay.robux) {
			biggestDay = day
		}
	}

	let busiestMonth: Highlights["busiestMonth"] = null

	for (const flow of months) {
		if (flow.purchases && (!busiestMonth || flow.spent > busiestMonth.robux)) {
			busiestMonth = { month: flow.month, robux: flow.spent, count: flow.purchases }
		}
	}

	return {
		spent,
		perMonth: months.length ? spent.robux / months.length : 0,
		perPurchase: spent.count ? spent.robux / spent.count : 0,
		biggest: biggest && momentOf(biggest),
		biggestDay,
		busiestMonth,
	}
}

export interface WeekHours {
	/** By weekday, Monday first, times 24 plus the local hour. */
	count: number[]
	robux: number[]
}

export const weekHours = (purchases: readonly SpendRecord[]): WeekHours => {
	const count = Array.from({ length: WEEKDAYS * HOURS }, () => 0)
	const robux = [...count]

	for (const record of purchases) {
		const date = new Date(record.at)
		const cell = ((date.getDay() + 6) % WEEKDAYS) * HOURS + date.getHours()
		count[cell]!++
		robux[cell]! += record.robux
	}

	return { count, robux }
}

/** Robux in by where they came from: bought, Premium, then each kind of earnings. */
export const sourcesOf = (records: readonly SpendRecord[]): SourceTotal[] => {
	const own = (key: string, label: string, kind: SpendRecord["kind"]): SourceTotal => ({
		key,
		label,
		...totalOf(records.filter((record) => record.kind === kind)),
	})

	return [
		own("bought", "Robux bought", "CurrencyPurchase"),
		own("premium", "Premium", "PremiumStipend"),
		own("returned", MOVED_LABELS.Returned, "Returned"),
		...bySource(records),
	]
		.filter((source) => source.count > 0)
		.toSorted((a, b) => b.robux - a.robux)
}

/** Purchases and trades, then each way Robux left without buying anything. */
export const destinationsOf = (records: readonly SpendRecord[]): SourceTotal[] => {
	const groups = new Map<string, SourceTotal>()

	for (const record of records) {
		const [key, label] =
			record.kind === "Purchase"
				? ["purchases", "Purchases"]
				: record.kind === "TradeRobux"
					? ["trades", "Trades"]
					: isMovedKind(record.kind)
						? [record.kind, MOVED_LABELS[record.kind]]
						: [null, ""]

		if (key) {
			const group = groups.get(key) ?? { key, label, robux: 0, count: 0 }
			group.robux += record.robux
			group.count++
			groups.set(key, group)
		}
	}

	return [...groups.values()].toSorted((a, b) => b.robux - a.robux)
}

export const TOP_COUNT = 8

export interface TopLists {
	experiences: GroupTotal[]
	creators: GroupTotal[]
	items: GroupTotal[]
	/** Items bought more than once, most often first. */
	mostBought: GroupTotal[]
	/** With each type's name as the page shows it. */
	types: (TypeTotal & { label: string })[]
}

export const topListsOf = (purchases: readonly SpendRecord[], limit = TOP_COUNT): TopLists => {
	const items = byItem(purchases)

	return {
		experiences: byExperience(purchases).slice(0, limit),
		creators: byCreator(purchases).slice(0, limit),
		items: items.slice(0, limit),
		mostBought: items
			.filter((item) => item.count > 1)
			.toSorted((a, b) => b.count - a.count || b.robux - a.robux)
			.slice(0, limit),
		types: byItemType(purchases)
			.slice(0, limit)
			.map((type) => Object.assign(type, { label: itemTypeLabel(type.type) })),
	}
}

export interface Insights {
	range: ResolvedRange
	/** From the first transaction's year to now, oldest first, for picking one; empty with none. */
	years: number[]
	months: MonthFlow[]
	received: Total
	highlights: Highlights
	/** Your first purchase ever, whatever the range. */
	first: Moment | null
	compare: YearCompare
	top: TopLists
	week: WeekHours
	sources: SourceTotal[]
	/** Where Robux went: purchases, DevEx, sent to others and so on. */
	destinations: SourceTotal[]
	/** Your best selling items. */
	sold: GroupTotal[]
	sales: number
}

/** Records oldest first, as the store gives them. */
export const insightsOf = (records: readonly SpendRecord[], range: InsightsRange, now: number): Insights => {
	const purchases = records.filter(isPurchase)
	const resolved = resolveRange(range, now, records[0]?.at ?? null)
	const shown = records.filter((record) => record.at >= resolved.from && record.at < resolved.to)
	const shownPurchases = shown.filter(isPurchase)
	const months = monthlyFlow(shown, resolved.months)
	const incoming = shown.filter((record) => !isOutflow(record))
	const outgoing = shown.filter(isOutflow)
	const sales = shown.filter(isSale)
	const thisYear = new Date(now).getFullYear()
	const firstYear = records[0] ? new Date(records[0].at).getFullYear() : null
	const first = purchases[0]

	return {
		range: resolved,
		years:
			firstYear === null
				? []
				: Array.from({ length: thisYear - firstYear + 1 }, (_, index) => firstYear + index),
		months,
		received: totalOf(incoming),
		highlights: highlightsOf(shownPurchases, months),
		first: first ? momentOf(first) : null,
		compare: compareYears(purchases, range.type === "year" ? range.year : thisYear, now),
		top: topListsOf(shownPurchases),
		week: weekHours(shownPurchases),
		sources: sourcesOf(incoming),
		destinations: destinationsOf(outgoing),
		sold: byItem(sales).slice(0, TOP_COUNT),
		sales: sales.length,
	}
}

/** The balance line within a range: from its left edge, or from the day before the history starts. */
export const balanceInRange = (history: BalanceHistory, from: number, to: number): BalancePoint[] => {
	const inside = history.points.filter((point) => point.at >= from && point.at < to)
	const before = history.points.findLast((point) => point.at < from)
	const first = inside[0]

	if (before) {
		return first?.at === from ? inside : [{ at: from, robux: before.robux }, ...inside]
	}

	return first
		? [{ at: Math.max(from, dayStart(first.at - 1)), robux: history.opening }, ...inside]
		: inside
}
