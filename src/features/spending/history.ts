import {
	byCreator,
	byExperience,
	byItemType,
	creatorKey,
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
	itemKey,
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
		own("premium", "Roblox Plus", "PremiumStipend"),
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

/** Robux in, by the way they came. */
export type InFlow = Extract<Flow, "bought" | "premium" | "earned" | "received">

const IN_FLOW_LABELS: Record<InFlow, string> = {
	bought: "Robux bought",
	premium: "Roblox Plus",
	earned: "Earned",
	received: "Sent to you",
}

export type FlowTarget = "experience" | "marketplace" | "trades" | "moved" | "other"

export interface FlowNode extends Total {
	key: string
	label: string
}

/** Enough to find the page of a creator, experience or item, as the top lists link them. */
export interface PageLink {
	list: "creator" | "experience" | "item"
	id: number
	type?: "User" | "Group"
	itemType?: string
	placeId?: number
}

export interface FlowOut extends FlowNode {
	target: FlowTarget
	link?: PageLink
}

export interface RobuxFlow {
	sources: (FlowNode & { key: InFlow })[]
	/** The biggest, then the rest together as Other. */
	targets: FlowOut[]
	/** Robux in less Robux out over the period. */
	net: number
}

const FLOW_TARGETS = 6
export const MARKETPLACE = "Marketplace"

const sumInto = <T extends Total>(map: Map<string, T>, key: string, make: () => T, robux: number) => {
	const entry = map.get(key) ?? make()
	entry.robux += robux
	entry.count++
	map.set(key, entry)
}

const experienceLink = (entry: { id: number; placeId?: number }): PageLink => ({
	list: "experience",
	id: entry.id,
	...(entry.placeId && { placeId: entry.placeId }),
})

const sumTotals = (totals: readonly Total[]): Total => ({
	robux: totals.reduce((sum, total) => sum + total.robux, 0),
	count: totals.reduce((sum, total) => sum + total.count, 0),
})

/** Robux in by how they came, and out by where they went: each experience, the Marketplace, trades and so on. */
export const robuxFlowOf = (records: readonly SpendRecord[], limit = FLOW_TARGETS): RobuxFlow => {
	const sources = new Map<string, FlowNode & { key: InFlow }>()
	const targets = new Map<string, FlowOut>()
	const experiences = new Map(byExperience(records.filter(isPurchase)).map((entry) => [entry.key, entry]))
	let net = 0

	for (const record of records) {
		const flow = flowOf(record)
		net += netOf(record)

		if (flow !== "spent" && flow !== "out") {
			sumInto(
				sources,
				flow,
				() => ({ key: flow, label: IN_FLOW_LABELS[flow], robux: 0, count: 0 }),
				record.robux,
			)
			continue
		}

		const experience = record.universeId ? experiences.get(String(record.universeId)) : undefined
		const [target, key, label]: [FlowTarget, string, string] =
			record.kind === "TradeRobux"
				? ["trades", "trades", "Trades"]
				: isMovedKind(record.kind)
					? ["moved", record.kind, MOVED_LABELS[record.kind]]
					: experience
						? ["experience", experience.key, experience.name]
						: ["marketplace", "marketplace", MARKETPLACE]
		sumInto(
			targets,
			key,
			() => ({
				target,
				key,
				label,
				robux: 0,
				count: 0,
				...(experience && target === "experience" && { link: experienceLink(experience) }),
			}),
			record.robux,
		)
	}

	const sorted = [...targets.values()].toSorted((a, b) => b.robux - a.robux)
	const rest = sorted.length > limit + 1 ? sorted.slice(limit) : []

	return {
		sources: [...sources.values()].toSorted((a, b) => b.robux - a.robux),
		targets: rest.length
			? [
					...sorted.slice(0, limit),
					{ target: "other", key: "other", label: "Other", ...sumTotals(rest) },
				]
			: sorted,
		net,
	}
}

export interface EraLane extends GroupTotal {
	/** Robux and purchases in each month of the range, in order. */
	months: Total[]
}

/** The experiences most spent in, and how much in each month: when you were into which. */
export const erasOf = (
	purchases: readonly SpendRecord[],
	months: readonly string[],
	limit = TOP_COUNT,
): EraLane[] => {
	const lanes = byExperience(purchases)
		.slice(0, limit)
		.map((entry): EraLane => Object.assign(entry, { months: months.map(() => ({ robux: 0, count: 0 })) }))
	const byKey = new Map(lanes.map((lane) => [lane.key, lane]))
	const column = new Map(months.map((month, index) => [month, index]))

	for (const record of purchases) {
		const month = byKey.get(String(record.universeId))?.months[column.get(monthKey(record.at)) ?? -1]

		if (month) {
			month.robux += record.robux
			month.count++
		}
	}

	return lanes
}

export interface Streak {
	/** Local midnight of its first and last day. */
	from: number
	to: number
	days: number
}

export interface DayGrid {
	/** The year picked, or null for the last 12 months. */
	year: number | null
	/** Local midnight of the first day. */
	from: number
	/** Days the grid covers, including any yet to come. */
	length: number
	/** Robux and purchases each day up to today, from the first. */
	robux: number[]
	count: number[]
	/** The most days in a row with a purchase, and without one, since the history starts. */
	spending: Streak | null
	resting: Streak | null
}

/** A picked year as itself; otherwise the last 12 months, as the whole history won't fit one grid. */
const calendarRange = (range: InsightsRange, now: number): { from: number; to: number } => {
	if (range.type === "year") {
		return { from: new Date(range.year, 0, 1).getTime(), to: new Date(range.year + 1, 0, 1).getTime() }
	}

	const { from, to } = resolveRange({ type: "last12" }, now, null)
	return { from, to }
}

/** Local midnight a number of days on. */
const dayAt = (from: number, days: number): number => {
	const date = new Date(from)
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}

/** Days between two local midnights, whatever the clocks did in between. */
const daysBetween = (from: number, to: number) => Math.round((to - from) / 864e5)

const longestRun = (days: readonly number[], from: number, start: number, spent: boolean): Streak | null => {
	let best: { at: number; days: number } | null = null
	let run = 0

	for (let index = start; index < days.length; index++) {
		run = days[index]! > 0 === spent ? run + 1 : 0

		if (run && (!best || run > best.days)) {
			best = { at: index - run + 1, days: run }
		}
	}

	return (
		best && {
			from: dayAt(from, best.at),
			to: dayAt(from, best.at + best.days - 1),
			days: best.days,
		}
	)
}

/** Records oldest first; since is when the history starts, so the time before it isn't a break. */
export const dayGridOf = (
	purchases: readonly SpendRecord[],
	range: InsightsRange,
	now: number,
	since: number | null,
): DayGrid => {
	const { from, to } = calendarRange(range, now)
	const length = daysBetween(from, to)
	const shown = Math.max(0, Math.min(length, daysBetween(from, dayStart(now)) + 1))
	const robux = Array.from({ length: shown }, () => 0)
	const count = [...robux]

	for (const record of purchases) {
		const index = daysBetween(from, dayStart(record.at))

		if (index >= 0 && index < shown) {
			robux[index]! += record.robux
			count[index]!++
		}
	}

	const start = since === null ? shown : Math.max(0, daysBetween(from, dayStart(since)))

	return {
		year: range.type === "year" ? range.year : null,
		from,
		length,
		robux,
		count,
		spending: longestRun(robux, from, start, true),
		resting: longestRun(robux, from, start, false),
	}
}

export interface SpendNode extends Total {
	key: string
	name: string
	/** Biggest first; past TREE_LIMIT, the rest are together under Other. */
	children?: SpendNode[]
	/** That Other, which only holds the rest of its siblings. */
	other?: true
	link?: PageLink
}

export const TREE_LIMIT = 12

// Keys only need to differ from their siblings', as a zoom is a path of them from the top.
const foldTail = (nodes: readonly SpendNode[]): SpendNode[] => {
	const sorted = nodes.toSorted((a, b) => b.robux - a.robux || b.count - a.count)

	if (sorted.length <= TREE_LIMIT) {
		return sorted
	}

	const rest = sorted.slice(TREE_LIMIT - 1)
	return [
		...sorted.slice(0, TREE_LIMIT - 1),
		{ key: "other", name: "Other", ...sumTotals(rest), children: foldTail(rest), other: true },
	]
}

/** Purchases by creator, then experience, then item. */
export const spendTreeOf = (purchases: readonly SpendRecord[]): SpendNode => {
	interface Branch extends SpendNode {
		branches: Map<string, Branch>
	}

	const branch = (key: string, name: string, link?: PageLink): Branch => ({
		key,
		name,
		robux: 0,
		count: 0,
		...(link && { link }),
		branches: new Map(),
	})
	const root = branch("", "")

	// Newest first, so each keeps the name and place it has now.
	for (const record of purchases.toSorted((a, b) => b.at - a.at)) {
		const place = record.placeId ? { placeId: record.placeId } : {}
		const path: [string, string, PageLink?][] = [
			record.creatorId && record.creatorType
				? [
						creatorKey(record.creatorType, record.creatorId),
						record.creatorName ?? `${record.creatorType} ${record.creatorId}`,
						{ list: "creator", id: record.creatorId, type: record.creatorType },
					]
				: ["creator:none", "Unknown creator"],
			record.universeId
				? [
						`game:${record.universeId}`,
						record.gameName ?? `Experience ${record.universeId}`,
						experienceLink({ id: record.universeId, ...place }),
					]
				: ["marketplace", MARKETPLACE],
			record.itemId && record.itemType
				? [
						itemKey(record.itemType, record.itemId),
						record.itemName ?? itemTypeLabel(record.itemType),
						{ list: "item", id: record.itemId, itemType: record.itemType, ...place },
					]
				: [`name:${record.itemName ?? ""}`, record.itemName ?? "Unknown item"],
		]
		let node = root
		root.robux += record.robux
		root.count++

		for (const [key, name, link] of path) {
			let next = node.branches.get(key)

			if (!next) {
				next = branch(key, name, link)
				node.branches.set(key, next)
			}

			next.robux += record.robux
			next.count++
			node = next
		}
	}

	const settle = ({ branches, ...node }: Branch): SpendNode =>
		branches.size ? { ...node, children: foldTail([...branches.values()].map(settle)) } : node

	return settle(root)
}

export interface Insights {
	range: ResolvedRange
	/** From the first transaction's year to now, oldest first, for picking one; empty with none. */
	years: number[]
	months: MonthFlow[]
	received: Total
	highlights: Highlights
	/** The first purchase in the range. */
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
	flow: RobuxFlow
	eras: EraLane[]
	days: DayGrid
	tree: SpendNode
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
	const first = shownPurchases[0]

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
		flow: robuxFlowOf(shown),
		eras: erasOf(shownPurchases, resolved.months),
		days: dayGridOf(purchases, range, now, records[0]?.at ?? null),
		tree: spendTreeOf(shownPurchases),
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
