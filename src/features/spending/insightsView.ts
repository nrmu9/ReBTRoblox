import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { findAll } from "@/dom/query"
import { backgroundScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import { formatNumber } from "@/util"
import type { GroupTotal } from "@/features/spending/data"
import type { ListKind } from "@/features/spending/breakdown"
import type { BalancePoint, FlowNode, PageLink, SpendNode } from "@/features/spending/history"
import {
	DAYS_IN_YEAR,
	changeText,
	HOURS,
	LAST_MONTHS,
	WEEKDAYS,
	dayAt,
	dayIndex,
	dayStart,
	daysBetween,
	monthAt,
	monthStart,
	readRange,
	robuxIn,
	type DayFlow,
	type Flows,
	type InsightsRange,
	type MonthFlow,
} from "@/features/spending/insightsDates"
import type { InsightsAnswer } from "@/features/spending/insightsSource"
import {
	barChart,
	calendar,
	createTip,
	dataTable,
	heatMap,
	HEAT_STEPS,
	legend,
	lineChart,
	rankList,
	sankey,
	treemap,
	type Brush,
	type RankEntry,
	type SankeyNode,
	type SankeySide,
	type SeriesColor,
	type Tick,
	type Tip,
	type TipContent,
} from "@/features/spending/insightsCharts"

// The Insights tab, loaded only when it's first opened.

type SpendingUi = typeof import("@/features/spending/ui")

// Borrowed from the page script: importing it here would make the build move it into main.js.
let ui: SpendingUi

export interface InsightsHost {
	userId: number
	signal: AbortSignal
	ui: SpendingUi
	/** Where the range buttons go, in the breakdown's header. */
	controls: HTMLElement
	holder: HTMLElement
	showIcons(list: ListKind, images: ReadonlyArray<readonly [GroupTotal, HTMLImageElement]>): void
	linkOf(entry: GroupTotal, list: ListKind): string | null
}

const RANGE_KEY = "spendingInsightsRange"
const CHART_HEIGHT = 220
// About how wide an x label needs to be to not run into the next.
const TICK_ROOM = 64
const MONTH_ROOM = 34
const DAY_ROOM = 44
const RESIZE_SLACK = 4

// Set by the tab: looks at just the stretch picked on a chart, from and to as local midnights.
let pickSpan: (from: number, to: number) => void = () => {}

const dayRange = (from: number, to: number) =>
	dayStart(from) === dayStart(to)
		? ui.formatDay(from)
		: new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).formatRange(
				from,
				to,
			)

const daysText = (days: number) => (days === 1 ? "1 day" : `${formatNumber(days)} days`)

/** Picking a stretch of days on a chart; units turns its own units into the first day and the day after the last. */
const brushOf = (
	data: InsightsAnswer,
	units: (from: number, to: number) => readonly [number, number],
	sums?: (from: number, to: number) => TipContent["rows"],
): Brush => {
	// Never wider than what's shown, as a month bar can reach past a picked stretch.
	const span = (a: number, b: number) => {
		const [from, to] = units(a, b)
		return [Math.max(from, data.range.from), Math.min(to, data.range.to)] as const
	}

	return {
		tipAt: (a, b) => {
			const [from, to] = span(a, b)
			return {
				title: dayRange(from, dayAt(to, -1)),
				rows: [
					...(sums?.(a, b) ?? []),
					{ color: null, label: "picked", value: daysText(daysBetween(from, to)) },
				],
			}
		},
		pick: (a, b) => {
			const [from, to] = span(a, b)

			if (to > from) {
				pickSpan(from, to)
			}
		},
	}
}

const BRUSH_HINT = "Drag across it to look closer"

/** A range as words in a sentence, like "Robux spent each day in …". */
const periodText = (range: InsightsRange): string => {
	switch (range.type) {
		case "last":
			return `the last ${range.months} months`
		case "month":
			return ui.formatPeriod(range.month)
		case "year":
			return String(range.year)
		case "all":
			return "your whole history"
		case "custom":
			return dayRange(range.from, dayAt(range.to, -1))
	}
}

const shortMonth = (year: number, month: number) =>
	new Date(year, month, 1).toLocaleDateString(undefined, { month: "short" })

const monthLabel = (month: string) => {
	const [year = 0, index = 1] = month.split("-").map(Number)
	return shortMonth(year, index - 1)
}

const rounded = (robux: number) => ui.robuxAmount(Math.round(robux))

/** Month starts across a time span, spaced so their labels fit, each January named by its year. */
const timeTicks = (from: number, to: number, width: number): Tick[] => {
	const start = new Date(from)
	const months: { at: number; year: number; month: number }[] = []

	for (let index = 0; ; index++) {
		const date = new Date(start.getFullYear(), start.getMonth() + index, 1)

		if (date.getTime() >= to) {
			break
		}

		if (date.getTime() >= from) {
			months.push({ at: date.getTime(), year: date.getFullYear(), month: date.getMonth() })
		}
	}

	const fit = Math.max(1, Math.floor(width / TICK_ROOM))
	const every = [1, 2, 3, 6, 12, 24, 60].find((step) => months.length / step <= fit) ?? 120
	return months
		.filter((entry) => (entry.year * 12 + entry.month) % every === 0)
		.map((entry) => ({
			at: entry.at,
			label: entry.month === 0 ? String(entry.year) : shortMonth(entry.year, entry.month),
		}))
}

interface Section {
	id: string
	title: string
	subtitle?: string
	legend?: HTMLElement
	chart: Element
	table?: () => HTMLElement
	notes?: string[]
}

const tile = (label: string, value: Node | string, note: string) => {
	const card = html`<div class="btr-insights-tile bg-shift-100 radius-medium padding-medium">
		<span class="text-caption-medium content-muted">${label}</span>
		<span class="btr-insights-tile-value text-heading-small content-default"></span>
		<span class="btr-insights-tile-note text-caption-small content-muted">${note}</span>
	</div>`
	card.querySelector(".btr-insights-tile-value")!.append(value)
	card.querySelector(".btr-insights-tile-note")!.setAttribute("title", note)
	return card
}

const tilesOf = (data: InsightsAnswer) => {
	const { highlights, first, received, out, range } = data
	const none = "None"
	// Purchases and trades are Spent; the rest left without buying anything.
	const sent = data.destinations.filter((entry) => entry.key !== "purchases" && entry.key !== "trades")

	return [
		tile("Spent", ui.robuxAmount(highlights.spent.robux), ui.purchasesText(highlights.spent.count)),
		tile("Received", ui.robuxAmount(received.robux), "Bought, Roblox Plus, earned and sent to you"),
		tile(
			"Cashed out or sent",
			ui.robuxAmount(out.robux),
			sent.length
				? sent.map((entry) => `${entry.label} ${formatNumber(entry.robux)}`).join(" · ")
				: "DevEx, Robux sent to others and the like",
		),
		tile(
			"Each month",
			rounded(highlights.perMonth),
			`On average, over ${ui.monthsText(range.months.length)}`,
		),
		tile("Each purchase", highlights.spent.count ? rounded(highlights.perPurchase) : none, "On average"),
		tile(
			"Biggest purchase",
			highlights.biggest ? ui.robuxAmount(highlights.biggest.robux) : none,
			highlights.biggest
				? `${highlights.biggest.name} · ${ui.formatDay(highlights.biggest.at)}`
				: "Nothing bought in this period",
		),
		tile(
			"Biggest day",
			highlights.biggestDay ? ui.robuxAmount(highlights.biggestDay.robux) : none,
			highlights.biggestDay
				? `${ui.formatDay(highlights.biggestDay.at)} · ${ui.purchasesText(highlights.biggestDay.count)}`
				: "Nothing bought in this period",
		),
		tile(
			"Busiest month",
			highlights.busiestMonth ? ui.robuxAmount(highlights.busiestMonth.robux) : none,
			highlights.busiestMonth
				? `${ui.formatPeriod(highlights.busiestMonth.month)} · ${ui.purchasesText(highlights.busiestMonth.count)}`
				: "Nothing bought in this period",
		),
		tile(
			"First purchase",
			first ? ui.formatDay(first.at) : none,
			first ? `${first.name} · ${formatNumber(first.robux)} Robux` : "Nothing bought in this period",
		),
	]
}

const balanceSection = (data: InsightsAnswer, width: number, tip: Tip): Section | null => {
	const { balance, notes, range } = data

	if (!balance) {
		return {
			id: "balance",
			title: "Balance",
			chart: html`<p class="text-body-medium content-muted margin-none">Couldn't read your balance</p>`,
		}
	}

	const now = Date.now()
	const end = Math.min(range.to, now)
	const points: BalancePoint[] = [...balance.line]
	const last = points.at(-1)

	if (last && last.at < end) {
		points.push({ at: end, robux: last.robux })
	}

	if (points.length < 2) {
		return null
	}

	const xs = points.map((point) => point.at)
	const values = points.map((point) => point.robux)
	const lowest = Math.min(...values)
	const chart = lineChart({
		width,
		height: CHART_HEIGHT,
		label: `Your balance from ${ui.formatDay(xs[0]!)} to ${ui.formatDay(end)}`,
		xs,
		xDomain: [Math.min(range.from, xs[0]!), end],
		xTicks: timeTicks(Math.min(range.from, xs[0]!), end, width),
		series: [{ label: "Balance", color: "first", values, step: true, area: true }],
		tip,
		tipAt: (index) => ({
			title: index === points.length - 1 && end === now ? "Now" : ui.formatDay(xs[index]!),
			rows: [{ color: "first", label: "End of the day", value: ui.robuxAmount(values[index]!) }],
		}),
		brush: brushOf(data, (from, to) => [dayStart(from), dayAt(to, 1)]),
	})

	const explain = [
		notes.pending
			? `${formatNumber(notes.pending)} Robux still pending from sales are left out until Roblox releases them.`
			: "",
		data.sales
			? "Sales count from the day they were made, though Roblox may hold their Robux for a few days."
			: "",
		notes.cutoff !== null ? `Starts on ${ui.formatDay(notes.cutoff)}, as ${ui.CUT_OFF}.` : "",
		lowest < 0
			? "It dips below zero, so some Robux that left your account aren't in your history, like Robux you sent to others."
			: "",
	]

	return {
		id: "balance",
		title: "Balance",
		subtitle: `Your Robux at the end of each day, worked out back from the ${formatNumber(balance.robux)} you have now. ${BRUSH_HINT}`,
		chart,
		table: () =>
			dataTable(
				["Day", "Balance"],
				balance.line
					.toReversed()
					.map((point) => [ui.formatDay(point.at), ui.robuxAmount(point.robux)]),
			),
		notes: explain.filter(Boolean),
	}
}

const OUT_LABEL = "Cashed out or sent"

const FLOW_SERIES = [
	{ label: "Spent", color: "first" },
	{ label: "Received", color: "second" },
	{ label: OUT_LABEL, color: "third" },
] as const

/** Each series' value, in FLOW_SERIES' order. */
const flowValues = (flow: Flows) => [flow.spent, robuxIn(flow), flow.out]

const flowRows = (flow: Flows): TipContent["rows"] => [
	{
		color: "first",
		label: `Spent, ${ui.purchasesText(flow.purchases)}`,
		value: ui.robuxAmount(flow.spent),
	},
	{ color: "second", label: "Received", value: ui.robuxAmount(robuxIn(flow)) },
	{ color: "third", label: OUT_LABEL, value: ui.robuxAmount(flow.out) },
]

const flowTip = (title: string, flow: Flows): TipContent => ({ title, rows: flowRows(flow) })

/** Several periods' flows together. */
const sumFlows = (flows: readonly Flows[]): Flows => {
	const sum: Flows = { spent: 0, purchases: 0, bought: 0, premium: 0, earned: 0, received: 0, out: 0 }

	for (const flow of flows) {
		for (const key of Object.keys(sum) as (keyof Flows)[]) {
			sum[key] += flow[key]
		}
	}

	return sum
}

const emptySection = (id: string, title: string, text: string): Section => ({
	id,
	title,
	chart: html`<p class="text-body-medium content-muted margin-none">${text}</p>`,
})

/** A label for each month there's room for, Januaries by their year once the year changes. */
const monthLabels = (months: readonly string[], width: number): string[] => {
	const everyOther = months.length * MONTH_ROOM > width
	const many = months.length > 24

	return months.map((month, index) => {
		const [year = "", number = ""] = month.split("-")
		const january = number === "01"
		return many
			? january
				? year
				: ""
			: everyOther && index % 2
				? ""
				: january && index > 0
					? year
					: monthLabel(month)
	})
}

/** A label for each day there's room for: the first and each 1st by their month, the rest by number. */
const dayLabels = (days: readonly DayFlow[], width: number): string[] => {
	const every = [1, 2, 7].find((step) => days.length * DAY_ROOM <= width * step) ?? 14

	return days.map((day, index) => {
		const date = new Date(day.at)

		if (index % every) {
			return ""
		}

		return index === 0 || date.getDate() <= every
			? date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
			: String(date.getDate())
	})
}

interface FlowBars {
	title: string
	unit: string
	labels: string[]
	flows: Flows[]
	/** Each bar's name in the tooltip and the table. */
	name(index: number): string
	/** Each bar's first day and the day after its last. */
	span(index: number): readonly [number, number]
}

/** A bar a day for a short range, otherwise a bar a month. */
const flowBars = (data: InsightsAnswer, width: number): FlowBars => {
	const { daily, months } = data

	if (daily) {
		return {
			title: "Day by day",
			unit: "Day",
			labels: dayLabels(daily, width),
			flows: daily,
			name: (index) => ui.formatDay(daily[index]!.at),
			span: (index) => [daily[index]!.at, dayAt(daily[index]!.at, 1)],
		}
	}

	return {
		title: "Each month",
		unit: "Month",
		labels: monthLabels(
			months.map((flow: MonthFlow) => flow.month),
			width,
		),
		flows: months,
		name: (index) => ui.formatPeriod(months[index]!.month),
		span: (index) => {
			const from = monthStart(months[index]!.month)
			return [from, monthAt(from, 1)]
		},
	}
}

const monthsSection = (data: InsightsAnswer, width: number, tip: Tip): Section => {
	const bars = flowBars(data, width)
	const { flows } = bars

	if (!flows.some((flow) => flow.spent || robuxIn(flow) || flow.out)) {
		return emptySection("months", bars.title, "Nothing spent, received or sent in this period")
	}

	return {
		id: "months",
		title: bars.title,
		subtitle: `Robux you spent; Robux you bought, earned, got with Roblox Plus or were sent; and Robux you cashed out or sent. ${BRUSH_HINT}`,
		legend: legend(FLOW_SERIES, "bar"),
		chart: barChart({
			width,
			height: CHART_HEIGHT,
			label: `Robux spent, received, and cashed out or sent, by ${bars.unit.toLowerCase()}`,
			series: FLOW_SERIES,
			groups: flows.map((flow, index) => ({ label: bars.labels[index]!, values: flowValues(flow) })),
			tip,
			tipAt: (index) => flowTip(bars.name(index), flows[index]!),
			brush: brushOf(
				data,
				(from, to) => [bars.span(from)[0], bars.span(to)[1]],
				(from, to) => flowRows(sumFlows(flows.slice(from, to + 1))),
			),
		}),
		table: () =>
			tallTable(
				dataTable(
					[bars.unit, "Spent", "Received", OUT_LABEL, "Purchases"],
					flows.map((flow, index) => [
						bars.name(index),
						ui.robuxAmount(flow.spent),
						ui.robuxAmount(robuxIn(flow)),
						ui.robuxAmount(flow.out),
						formatNumber(flow.purchases),
					]),
				),
			),
	}
}

const LEAP_YEAR = 2024

const dayLabel = (index: number) =>
	new Date(LEAP_YEAR, 0, 1 + index).toLocaleDateString(undefined, { month: "short", day: "numeric" })

const compareSection = (data: InsightsAnswer, width: number, tip: Tip): Section => {
	const { current, previous, robux, previousRobux } = data.compare
	const xs = Array.from({ length: DAYS_IN_YEAR }, (_, index) => index)
	const thisYear = current.through < DAYS_IN_YEAR - 1
	const change = changeText(robux, previousRobux)
	const subtitle = thisYear
		? `${formatNumber(robux)} Robux so far${change ? `, ${change} by this date in ${previous.year}` : ""}`
		: `${formatNumber(robux)} Robux in all${change ? `, ${change} in ${previous.year}` : ""}`
	const series = [
		{ label: String(current.year), color: "first" as SeriesColor },
		{ label: String(previous.year), color: "context" as SeriesColor },
	]
	const monthStarts = Array.from({ length: 12 }, (_, month) =>
		dayIndex(new Date(LEAP_YEAR, month, 1).getTime()),
	)
	const everyOther = 12 * MONTH_ROOM * 1.4 > width
	const title = `Spent in ${current.year} against ${previous.year}`

	if (!robux && !previous.days.at(-1) && !current.days.at(-1)) {
		return emptySection("compare", title, `Nothing bought in ${previous.year} or ${current.year}`)
	}

	return {
		id: "compare",
		title,
		subtitle,
		legend: legend(series, "line"),
		chart: lineChart({
			width,
			height: CHART_HEIGHT,
			label: `Robux spent through ${current.year}, against ${previous.year}`,
			xs,
			xDomain: [0, DAYS_IN_YEAR - 1],
			xTicks: monthStarts.flatMap((at, month) =>
				everyOther && month % 2 ? [] : [{ at, label: shortMonth(LEAP_YEAR, month) }],
			),
			series: [
				{
					...series[0]!,
					values: current.days.map((value, index) => (index > current.through ? NaN : value)),
				},
				{ ...series[1]!, values: previous.days },
			],
			tip,
			tipAt: (index) => ({
				title: `By ${dayLabel(index)}`,
				rows: [
					...(index <= current.through
						? [
								{
									color: "first" as const,
									label: String(current.year),
									value: ui.robuxAmount(current.days[index]!),
								},
							]
						: []),
					{
						color: "context",
						label: String(previous.year),
						value: ui.robuxAmount(previous.days[index]!),
					},
				],
			}),
		}),
		table: () =>
			dataTable(
				["By the end of", String(current.year), String(previous.year)],
				monthStarts.map((start, month) => {
					const last = (monthStarts[month + 1] ?? DAYS_IN_YEAR) - 1
					return [
						dayLabel(last),
						start > current.through
							? ""
							: ui.robuxAmount(current.days[Math.min(last, current.through)]!),
						ui.robuxAmount(previous.days[last]!),
					]
				}),
			),
	}
}

const iconFor = () => {
	const image = document.createElement("img")
	image.alt = ""
	return image
}

const topList = (
	host: InsightsHost,
	title: string,
	entries: readonly GroupTotal[],
	list: ListKind,
	note: (entry: GroupTotal) => Node | string,
	color: SeriesColor,
	by: "robux" | "count" = "robux",
) => {
	const images: [GroupTotal, HTMLImageElement][] = []
	const rows: RankEntry[] = entries.map((entry) => {
		const icon = iconFor()
		images.push([entry, icon])
		return {
			name: entry.name,
			link: host.linkOf(entry, list),
			note: note(entry),
			value: entry.robux,
			...(by === "count" ? { bar: entry.count } : {}),
			icon,
		}
	})

	const part = html`<section class="btr-insights-list">
		<h3 class="text-title-medium content-default margin-none">${title}</h3>
	</section>`
	part.append(rows.length ? rankList(rows, color, ui.robuxAmount) : ui.emptyLine())
	host.showIcons(list, images)
	return part
}

const timesText = (entry: GroupTotal) => (entry.count > 1 ? ui.timesText(entry.count) : "")

/** Monday first. */
const weekdayNames = (weekday: "short" | "long") => {
	const monday = new Date(2024, 0, 8)
	return Array.from({ length: WEEKDAYS }, (_, day) =>
		new Date(monday.getTime() + day * 864e5).toLocaleDateString(undefined, { weekday }),
	)
}

const heatScale = (less: string, more: string) => {
	const scale = html`<div class="btr-insights-heat-scale text-caption-medium content-muted">
		${less}<span class="btr-insights-heat-steps"></span>${more}
	</div>`

	for (let step = 1; step <= HEAT_STEPS; step++) {
		const swatch = html`<span class="btr-insights-heat-cell"></span>`
		swatch.dataset["step"] = String(step)
		scale.querySelector(".btr-insights-heat-steps")!.append(swatch)
	}

	return scale
}

const weekSection = (data: InsightsAnswer, tip: Tip): Section => {
	const days = weekdayNames("short")
	const longDays = weekdayNames("long")
	const hours = Array.from({ length: HOURS }, (_, hour) =>
		new Date(2024, 0, 7, hour).toLocaleTimeString(undefined, { hour: "numeric" }),
	)
	const { count, robux } = data.week

	return {
		id: "week",
		title: "When you buy",
		subtitle: "Purchases by day of the week and hour, in your time zone",
		legend: heatScale("Fewer", "More"),
		chart: heatMap({
			label: "Purchases by day of the week and hour",
			rows: days,
			columns: hours,
			labelEvery: 3,
			values: count,
			tip,
			tipAt: (index) => ({
				title: `${longDays[Math.floor(index / HOURS)]}, ${hours[index % HOURS]}`,
				rows: [
					{
						color: null,
						label: ui.purchasesText(count[index]!),
						value: ui.robuxAmount(robux[index]!),
					},
				],
			}),
		}),
		table: () => {
			const table = dataTable(
				["Hour", ...days],
				hours.map((hour, column) =>
					[hour].concat(days.map((_, day) => formatNumber(count[day * HOURS + column]!))),
				),
			)
			const holder = html`<div class="btr-insights-scroll"></div>`
			holder.append(table)
			return holder
		},
	}
}

const share = (part: number, whole: number) => {
	const percent = whole ? Math.round((part / whole) * 100) : 0
	return percent === 0 && part > 0 ? "<1%" : `${percent}%`
}

/** A table too long to show whole, scrolled within. */
const tallTable = (table: HTMLElement) => {
	const holder = html`<div class="btr-insights-scroll btr-insights-tall"></div>`
	holder.append(table)
	return holder
}

const dayOf = (from: number, index: number) => {
	const date = new Date(from)
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + index).getTime()
}

const daysSection = (data: InsightsAnswer, width: number, tip: Tip): Section => {
	const { year, from, length, whole, robux, count, spending, resting } = data.days
	const period =
		year !== null
			? String(year)
			: whole
				? periodText(data.picked)
				: data.picked.type === "custom"
					? `the last 12 months of ${dayRange(data.range.from, dayAt(data.range.to, -1))}`
					: "the last 12 months"
	const title = "Each day"

	if (!robux.some((value) => value > 0)) {
		return emptySection("days", title, `Nothing bought in ${period}`)
	}

	return {
		id: "days",
		title,
		subtitle: `Robux spent each day in ${period}. ${BRUSH_HINT}`,
		legend: heatScale("Less", "More"),
		chart: calendar({
			width,
			label: `Robux spent each day in ${period}`,
			from,
			length,
			values: robux,
			weekdays: weekdayNames("short"),
			monthLabel: (at) => {
				const date = new Date(at)
				return date.getMonth() === 0 && year === null
					? String(date.getFullYear())
					: shortMonth(date.getFullYear(), date.getMonth())
			},
			tip,
			tipAt: (index) => ({
				title: ui.formatDay(dayOf(from, index)),
				rows: [
					{
						color: null,
						label: ui.purchasesText(count[index]!),
						value: ui.robuxAmount(robux[index]!),
					},
				],
			}),
			brush: brushOf(
				data,
				(first, last) => [dayAt(from, first), dayAt(from, last + 1)],
				(first, last) => {
					const days = robux.slice(first, last + 1)
					const bought = count.slice(first, last + 1).reduce((sum, value) => sum + value, 0)
					return [
						{
							color: null,
							label: ui.purchasesText(bought),
							value: ui.robuxAmount(days.reduce((sum, value) => sum + value, 0)),
						},
					]
				},
			),
		}),
		table: () =>
			tallTable(
				dataTable(
					["Day", "Purchases", "Robux"],
					robux
						.flatMap((value, index) =>
							value > 0
								? [
										[
											ui.formatDay(dayOf(from, index)),
											formatNumber(count[index]!),
											ui.robuxAmount(value),
										],
									]
								: [],
						)
						.toReversed(),
				),
			),
		notes: [
			spending
				? `Longest spending streak: ${daysText(spending.days)} (${dayRange(spending.from, spending.to)}).`
				: "",
			resting
				? `Longest break: ${daysText(resting.days)} (${dayRange(resting.from, resting.to)}).`
				: "",
		].filter(Boolean),
	}
}

// Room the experience names take beside the lanes.
const LANE_NAMES = 180

const erasSection = (data: InsightsAnswer, width: number, tip: Tip): Section => {
	const lanes = data.eras
	const months = data.range.months
	const title = "Experiences over time"

	if (!lanes.length) {
		return emptySection("eras", title, "Nothing bought in experiences in this period")
	}

	return {
		id: "eras",
		title,
		subtitle: "Robux spent each month in the experiences you spent the most in",
		legend: heatScale("Less", "More"),
		chart: heatMap({
			label: "Robux spent each month in your top experiences",
			rows: lanes.map((lane) => lane.name),
			columns: monthLabels(months, width - LANE_NAMES),
			labelEvery: 1,
			values: lanes.flatMap((lane) => lane.months.map((month) => month.robux)),
			scale: "root",
			tip,
			tipAt: (index) => {
				const lane = lanes[Math.floor(index / months.length)]!
				const column = index % months.length
				const month = lane.months[column]!
				return {
					title: `${lane.name}, ${ui.formatPeriod(months[column]!)}`,
					rows: [
						{
							color: null,
							label: ui.purchasesText(month.count),
							value: ui.robuxAmount(month.robux),
						},
					],
				}
			},
		}),
		table: () => {
			const table = dataTable(
				["Month", ...lanes.map((lane) => lane.name)],
				months.flatMap((month, column) =>
					lanes.some((lane) => lane.months[column]!.robux)
						? [
								[
									ui.formatPeriod(month),
									...lanes.map((lane) => ui.robuxAmount(lane.months[column]!.robux)),
								],
							]
						: [],
				),
			)
			return tallTable(table)
		},
	}
}

const BALANCE_IN = "From your balance"
const BALANCE_OUT = "Added to your balance"

/** The page a creator, experience or item links to, worked out as the top lists do. */
const pageOf = (host: InsightsHost, name: string, link: PageLink | undefined): string | null =>
	link ? host.linkOf({ key: "", name, robux: 0, count: 0, last: 0, ...link }, link.list) : null

const linkedName = (name: string, link: string | null): Node | string =>
	link ? html`<a class="btr-spending-link text-link" href="${link}">${name}</a>` : name

const flowSection = (host: InsightsHost, data: InsightsAnswer, width: number, tip: Tip): Section => {
	const { sources, targets, net } = data.flow
	const title = "Robux in and out"

	if (!sources.length && !targets.length) {
		return emptySection("flow", title, "Nothing spent or received in this period")
	}

	const left: SankeyNode[] = sources.map((source) => ({
		label: source.label,
		value: source.robux,
		color: "second",
	}))
	// Coloured as the bars each month are: what was spent, and what was cashed out or sent.
	const right: SankeyNode[] = targets.map((target) => ({
		label: target.label,
		value: target.robux,
		color: target.target === "moved" ? "third" : "first",
		link: pageOf(host, target.label, target.link),
	}))
	const robuxIn = sources.reduce((sum, source) => sum + source.robux, 0)
	const robuxOut = targets.reduce((sum, target) => sum + target.robux, 0)

	if (net < 0) {
		left.push({ label: BALANCE_IN, value: -net, color: "context" })
	} else if (net > 0) {
		right.push({ label: BALANCE_OUT, value: net, color: "context" })
	}

	const total = left.reduce((sum, node) => sum + node.value, 0)
	const countText = (side: SankeySide, index: number) => {
		const node = side === "sources" ? sources[index] : targets[index]

		if (!node) {
			return net < 0 ? "More went out than came in" : "More came in than went out"
		}

		const kind = "target" in node ? node.target : node.key
		return kind === "premium"
			? ui.monthsText(node.count)
			: kind === "experience" || kind === "marketplace" || ("target" in node && kind === "other")
				? ui.purchasesText(node.count)
				: ""
	}

	/** What an Other holds, each by name. */
	const partRows = (node: FlowNode | undefined): TipContent["rows"] =>
		(node?.parts ?? []).map((part) => ({
			color: null,
			label: part.label,
			value: ui.robuxAmount(part.robux),
		}))

	// An Other's parts are listed in the table too, each under it.
	const rowsOf = (nodes: readonly SankeyNode[], flows: readonly FlowNode[]) =>
		nodes.flatMap((node, index) => [
			[linkedName(node.label, node.link ?? null), ui.robuxAmount(node.value)],
			...(flows[index]?.parts ?? []).map((part) => [`· ${part.label}`, ui.robuxAmount(part.robux)]),
		])

	return {
		id: "flow",
		title,
		subtitle: "Where your Robux came from, and where they went",
		chart: sankey({
			width,
			label: "Where your Robux came from, and where they went",
			sources: left,
			targets: right,
			amount: formatNumber,
			tip,
			tipAt: (side, index) => {
				if (side === "pool") {
					return {
						title: "In and out",
						rows: [
							{ color: "second", label: "Robux in", value: ui.robuxAmount(robuxIn) },
							{ color: "first", label: "Robux out", value: ui.robuxAmount(robuxOut) },
							...(net
								? [
										{
											color: "context" as const,
											label: net > 0 ? BALANCE_OUT : BALANCE_IN,
											value: ui.robuxAmount(Math.abs(net)),
										},
									]
								: []),
						],
					}
				}

				const node = (side === "sources" ? left : right)[index]!
				const note = countText(side, index)
				return {
					title: node.label,
					rows: [
						{ color: node.color, label: note, value: ui.robuxAmount(node.value) },
						{
							color: null,
							label: side === "sources" ? "of Robux in" : "of Robux out",
							value: share(node.value, total),
						},
						...partRows(side === "sources" ? sources[index] : targets[index]),
					],
				}
			},
		}),
		table: () => {
			const tables = html`<div class="btr-insights-lists"></div>`
			tables.append(
				dataTable(["Came from", "Robux"], rowsOf(left, sources)),
				dataTable(["Went to", "Robux"], rowsOf(right, targets)),
			)
			return tables
		},
	}
}

const TREE_HEIGHT = 340
// Kept across redraws, as the scan redraws the tab every few seconds while it reads.
let treePath: readonly string[] = []

const treeSection = (host: InsightsHost, data: InsightsAnswer, width: number, tip: Tip): Section => {
	const { tree } = data
	const title = "What your Robux went to"
	// Purchases alone open straight on their creators, as they always have.
	const onlyPurchases = tree.children?.length === 1 && tree.children[0]!.key === "purchases"

	if (!tree.children?.length) {
		return emptySection("tree", title, "Nothing spent, cashed out or sent in this period")
	}

	const bought = new Set<SpendNode>()
	const markBought = (node: SpendNode) => {
		bought.add(node)
		node.children?.forEach(markBought)
	}
	tree.children.filter((node) => node.key === "purchases").forEach(markBought)
	const names = onlyPurchases ? 3 : 4

	/** Each item with its creator and experience, and each other kind with who got it, the biggest first. */
	const itemRows = () => {
		const rows: { robux: number; cells: (Node | string)[] }[] = []
		const walk = (node: SpendNode, path: (Node | string)[]) => {
			const skip = node.other || node === tree || (onlyPurchases && node.key === "purchases")
			const named = skip ? path : [...path, linkedName(node.name, pageOf(host, node.name, node.link))]

			if (node.children) {
				node.children.forEach((child) => walk(child, named))
			} else {
				const cells = [...named, ...Array.from({ length: names - named.length }, () => "")]
				rows.push({
					robux: node.robux,
					cells: [...cells, formatNumber(node.count), ui.robuxAmount(node.robux)],
				})
			}
		}

		walk(tree, [])
		return rows.toSorted((a, b) => b.robux - a.robux).map((row) => row.cells)
	}

	return {
		id: "tree",
		title,
		subtitle: onlyPurchases
			? "Purchases by creator, then experience, then item. Click a box to zoom in"
			: "Purchases by creator, then experience, then item, beside DevEx, trades and Robux sent. Click a box to zoom in",
		chart: treemap({
			width,
			height: TREE_HEIGHT,
			label: "Robux out by what they went to: purchases by creator, experience and item, then the rest",
			root: tree,
			path: treePath,
			rootName: "Everything",
			amount: formatNumber,
			tip,
			tipAt: (node, parent) => ({
				title: node.name,
				rows: [
					{
						color: null,
						label: bought.has(node) ? ui.purchasesText(node.count) : ui.timesText(node.count),
						value: ui.robuxAmount(node.robux),
					},
					{
						color: null,
						label: parent === tree ? "of everything" : `of ${parent.name}`,
						value: share(node.robux, parent.robux),
					},
				],
			}),
			linkOf: (node) => pageOf(host, node.name, node.link),
			onZoom: (path) => {
				treePath = path
			},
		}),
		table: () =>
			tallTable(
				dataTable(
					[
						...(onlyPurchases ? [] : ["Went to"]),
						onlyPurchases ? "Creator" : "Creator or who got them",
						"Experience",
						"Item",
						onlyPurchases ? "Purchases" : "Times",
						"Robux",
					],
					itemRows(),
					names,
				),
			),
	}
}

const sectionElement = (section: Section, tables: Set<string>) => {
	const part = html`<section class="btr-insights-section">
		<div class="btr-insights-section-head">
			<div class="btr-insights-section-text">
				<h3 class="text-title-medium content-default margin-none">${section.title}</h3>
			</div>
		</div>
		<div class="btr-insights-body"></div>
	</section>`
	const text = part.querySelector(".btr-insights-section-text")!
	const head = part.querySelector(".btr-insights-section-head")!
	const body = part.querySelector<HTMLElement>(".btr-insights-body")!

	if (section.subtitle) {
		text.append(html`<p class="text-body-small content-muted margin-none">${section.subtitle}</p>`)
	}

	const showTable = section.table && tables.has(section.id)
	body.append(showTable ? section.table!() : section.chart)

	if (section.legend && !showTable) {
		part.insertBefore(section.legend, body)
	}

	if (section.table) {
		const toggle = html`<button type="button" class="btn-link btr-insights-toggle text-label-small">
			${showTable ? "Show chart" : "Show table"}
		</button>`
		toggle.dataset["section"] = section.id
		head.append(toggle)
	}

	if (section.notes?.length) {
		part.append(
			html`<p class="text-caption-medium content-muted margin-none">${section.notes.join(" ")}</p>`,
		)
	}

	return part
}

const sourceEntries = (data: InsightsAnswer): RankEntry[] =>
	data.sources.map((source) => ({
		name: source.label,
		link: null,
		note: source.key === "premium" ? ui.monthsText(source.count) : "",
		value: source.robux,
	}))

const destinationEntries = (data: InsightsAnswer): RankEntry[] =>
	data.destinations.map((destination) => ({
		name: destination.label,
		link: null,
		note: destination.key === "purchases" ? ui.purchasesText(destination.count) : "",
		value: destination.robux,
	}))

const flowList = (title: string, entries: RankEntry[], color: "first" | "second") => {
	const list = html`<section class="btr-insights-list">
		<h3 class="text-title-medium content-default margin-none">${title}</h3>
	</section>`
	list.append(rankList(entries, color, ui.robuxAmount))
	return list
}

/** Charts that share a tooltip, one after another. */
const chartGroup = (tables: Set<string>, ...make: ((tip: Tip) => Section | null)[]) => {
	const holder = html`<div class="btr-insights-charts"></div>`
	const tip = createTip(holder)

	for (const section of make.map((build) => build(tip))) {
		if (section) {
			holder.append(sectionElement(section, tables))
		}
	}

	return holder
}

const render = (host: InsightsHost, data: InsightsAnswer, width: number, tables: Set<string>) => {
	const parts: HTMLElement[] = []

	if (!data.years.length) {
		parts.push(
			ui.statusLine(
				data.notes.scanning ? ui.scanningText(null) : "Nothing in your transaction history yet",
			),
		)
		return parts
	}

	if (data.notes.scanning) {
		parts.push(ui.statusLine("Still reading your transaction history, so some of it is missing for now"))
	}

	const tiles = html`<div class="btr-insights-tiles"></div>`
	tiles.append(...tilesOf(data))
	parts.push(tiles)

	parts.push(
		chartGroup(
			tables,
			(tip) => balanceSection(data, width, tip),
			(tip) => monthsSection(data, width, tip),
			(tip) => daysSection(data, width, tip),
			(tip) => compareSection(data, width, tip),
		),
		chartGroup(
			tables,
			(tip) => treeSection(host, data, width, tip),
			(tip) => erasSection(data, width, tip),
		),
	)

	const { top } = data
	const lists = html`<div class="btr-insights-lists"></div>`
	lists.append(
		topList(
			host,
			"Top experiences",
			top.experiences,
			"experience",
			(entry) => ui.purchasesText(entry.count),
			"first",
		),
		topList(
			host,
			"Top creators",
			top.creators,
			"creator",
			(entry) => ui.purchasesText(entry.count),
			"first",
		),
		topList(host, "Top items", top.items, "item", timesText, "first"),
		topList(host, "Most bought", top.mostBought, "item", timesText, "first", "count"),
	)

	const types = html`<section class="btr-insights-list">
		<h3 class="text-title-medium content-default margin-none">By item type</h3>
	</section>`
	types.append(
		top.types.length
			? rankList(
					top.types.map((type) => ({
						name: type.label,
						link: null,
						note: ui.purchasesText(type.count),
						value: type.robux,
					})),
					"first",
					ui.robuxAmount,
				)
			: ui.emptyLine(),
	)
	lists.append(types)
	parts.push(lists)

	parts.push(
		chartGroup(
			tables,
			(tip) => weekSection(data, tip),
			(tip) => flowSection(host, data, width, tip),
		),
	)

	if (data.sources.length || data.destinations.length) {
		const flows = html`<div class="btr-insights-lists"></div>`

		if (data.destinations.length) {
			flows.append(flowList("Where your Robux went", destinationEntries(data), "first"))
		}

		if (data.sources.length) {
			flows.append(flowList("Where your Robux came from", sourceEntries(data), "second"))
		}

		parts.push(flows)
	}

	if (data.sold.length || data.payers.length) {
		const revenue = html`<div class="btr-insights-lists"></div>`

		if (data.sold.length) {
			revenue.append(
				topList(
					host,
					"Top selling items",
					data.sold,
					"item",
					(entry) => ui.salesText(entry.count),
					"second",
				),
			)
		}

		if (data.payers.length) {
			revenue.append(
				topList(
					host,
					"Communities that paid you",
					data.payers,
					"community",
					(entry) => ui.payoutsText(entry.count),
					"second",
				),
			)
		}

		parts.push(revenue)
	}

	return parts
}

interface Choice {
	label: string
	range: InsightsRange
	current: boolean
}

/** Roblox's own dropdown, built as the page's Date Range one is. */
const dropdown = (id: string, label: string, signal: AbortSignal, onPick: (range: InsightsRange) => void) => {
	const element = html`<div class="dropdown-btn btr-insights-dropdown">
		<label class="font-caption-header text" for="${id}">${label}</label>
		<div class="input-group-btn dropdown btn-group">
			<button
				id="${id}"
				type="button"
				aria-haspopup="true"
				aria-expanded="false"
				class="input-dropdown-btn dropdown-toggle btn btn-default"
			>
				<span class="rbx-selection-label"></span><span class="icon-down-16x16"></span>
			</button>
			<ul role="menu" class="dropdown-menu" aria-labelledby="${id}"></ul>
		</div>
	</div>`
	const group = element.querySelector<HTMLElement>(".dropdown")!
	const button = element.querySelector<HTMLButtonElement>("button")!
	const menu = element.querySelector<HTMLElement>("ul")!
	let choices: Choice[] = []

	const items = () => findAll<HTMLAnchorElement>(menu, "a")

	const close = (focus = false) => {
		group.classList.remove("open")
		button.setAttribute("aria-expanded", "false")

		if (focus) {
			button.focus()
		}
	}

	const open = () => {
		group.classList.add("open")
		button.setAttribute("aria-expanded", "true")
		const current = choices.findIndex((choice) => choice.current)
		const item = items()[Math.max(0, current)]
		item?.focus()
		item?.scrollIntoView({ block: "nearest" })
	}

	on(button, "click", () => (group.classList.contains("open") ? close() : open()))
	on(button, "keydown", (ev: KeyboardEvent) => {
		if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
			ev.preventDefault()
			open()
		}
	})
	on(menu, "keydown", (ev: KeyboardEvent) => {
		const all = items()
		const at = all.indexOf(document.activeElement as HTMLAnchorElement)
		const moves: Record<string, number> = {
			ArrowDown: 1,
			ArrowUp: -1,
			Home: -all.length,
			End: all.length,
		}
		const move = moves[ev.key]

		if (move !== undefined) {
			ev.preventDefault()
			all[Math.min(all.length - 1, Math.max(0, at + move))]?.focus()
		} else if (ev.key === "Escape") {
			ev.preventDefault()
			close(true)
		} else if (ev.key === "Tab") {
			close()
		}
	})
	on(menu, "click", "a", (ev) => {
		ev.preventDefault()
		const choice = choices[items().indexOf(ev.currentTarget)]
		close(true)

		if (choice && !choice.current) {
			onPick(choice.range)
		}
	})
	on(
		document,
		"pointerdown",
		(ev: PointerEvent) => {
			if (!element.contains(ev.target as Node)) {
				close()
			}
		},
		{ signal },
	)

	return {
		element,
		set(text: string, next: Choice[]) {
			choices = next
			const shown = element.querySelector<HTMLElement>(".rbx-selection-label")!
			shown.textContent = text
			shown.title = text
			menu.replaceChildren(
				...next.map((choice) => {
					const item = html`<li role="presentation">
						<a role="menuitem" tabindex="-1" href="#">${choice.label}</a>
					</li>`
					item.classList.toggle("active", choice.current)
					return item
				}),
			)
		},
		show(shown: boolean) {
			element.hidden = !shown
		},
	}
}

type Period = Exclude<InsightsRange, { type: "custom" }>

const PICKED = "Picked on a chart"

/** The Period dropdown's choices: a month and a year stand for picking one in the next dropdown. */
const periodChoices = (base: Period, month: string, year: number, custom: boolean): Choice[] => [
	...LAST_MONTHS.map((months) => ({
		label: `Last ${months} months`,
		range: { type: "last", months } as const,
		current: !custom && base.type === "last" && base.months === months,
	})),
	{ label: "One month", range: { type: "month", month }, current: !custom && base.type === "month" },
	{ label: "One year", range: { type: "year", year }, current: !custom && base.type === "year" },
	{ label: "All time", range: { type: "all" }, current: !custom && base.type === "all" },
]

/** Every month since the history starts, the newest first. */
const monthsSince = (since: number | null, now: number): string[] => {
	const months: string[] = []

	for (let at = monthAt(now); at >= monthAt(since ?? now); at = monthAt(at, -1)) {
		const date = new Date(at)
		months.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`)
	}

	return months
}

export const showInsights = (host: InsightsHost): void => {
	ui = host.ui
	const now = () => Date.now()
	const thisYear = new Date().getFullYear()
	const remembered = readRange(btrLocalStorage.getItem<unknown>(RANGE_KEY))
	let base: Period = remembered && remembered.type !== "custom" ? remembered : { type: "last", months: 12 }
	let range: InsightsRange = base
	// What One month and One year go back to, once picked.
	let lastMonth = base.type === "month" ? base.month : monthsSince(null, now())[0]!
	let lastYear = base.type === "year" ? base.year : thisYear
	let data: InsightsAnswer | null = null
	let drawn = ""
	let asked = 0
	let width = 0
	const tables = new Set<string>()

	const pick = (next: InsightsRange) => {
		range = next

		if (next.type !== "custom") {
			base = next
			lastMonth = next.type === "month" ? next.month : lastMonth
			lastYear = next.type === "year" ? next.year : lastYear
			btrLocalStorage.setItem(RANGE_KEY, next)
		}

		treePath = []
		void load()
	}

	const period = dropdown("btr-insights-period", "Period", host.signal, pick)
	const detail = dropdown("btr-insights-detail", "Month", host.signal, pick)
	const reset = html`<div class="btr-insights-reset">
		<span class="font-caption-header text btr-insights-picked"></span>
		<button type="button" class="btn-secondary-md">Reset</button>
	</div>`
	const slot = html`<div class="btr-insights-slot"></div>`
	slot.append(detail.element, reset)
	const controls = html`<div class="btr-insights-controls"></div>`
	controls.append(period.element, slot)

	const root = html`<div class="btr-insights"></div>`
	root.append(ui.statusLine(ui.LOADING))
	host.controls.replaceChildren(controls)
	host.holder.replaceChildren(root)

	const renderControls = () => {
		const custom = range.type === "custom"
		const choices = periodChoices(base, lastMonth, lastYear, custom)
		period.set(custom ? PICKED : (choices.find((choice) => choice.current)?.label ?? ""), choices)
		reset.hidden = !custom
		reset.querySelector(".btr-insights-picked")!.textContent =
			range.type === "custom" ? dayRange(range.from, dayAt(range.to, -1)) : ""
		detail.show(!custom && (base.type === "month" || base.type === "year"))

		const shown = base

		if (shown.type === "month") {
			detail.element.querySelector("label")!.textContent = "Month"
			detail.set(
				ui.formatPeriod(shown.month),
				monthsSince(data?.since ?? null, now()).map((month) => ({
					label: ui.formatPeriod(month),
					range: { type: "month", month },
					current: month === shown.month,
				})),
			)
		} else if (shown.type === "year") {
			detail.element.querySelector("label")!.textContent = "Year"
			const years = data?.years.length ? data.years : [thisYear]
			detail.set(
				String(shown.year),
				years.toReversed().map((year) => ({
					label: String(year),
					range: { type: "year", year },
					current: year === shown.year,
				})),
			)
		}
	}

	pickSpan = (from, to) => pick({ type: "custom", from, to })
	on(reset.querySelector("button")!, "click", () => pick(base))

	// clientWidth counts the padding, which the charts can't use.
	const usableWidth = () => {
		const style = getComputedStyle(root)
		return root.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
	}

	const draw = () => {
		width = usableWidth()

		if (data && width > 0) {
			root.replaceChildren(...render(host, data, width, tables))
		}
	}

	const load = async () => {
		const mine = ++asked
		root.classList.add("btr-insights-loading")
		renderControls()
		const answer = await backgroundScript.ask("spendingInsights", { userId: host.userId, range })

		if (mine !== asked || host.signal.aborted) {
			return
		}

		root.classList.remove("btr-insights-loading")

		if (!answer) {
			drawn = ""
			root.replaceChildren(ui.statusLine("Couldn't read your history", true))
			return
		}

		// The scan announces itself often; what didn't change isn't drawn again under the pointer.
		const json = JSON.stringify(answer)

		if (json === drawn) {
			return
		}

		drawn = json
		data = answer
		renderControls()
		draw()

		// A month or year remembered from another account's history, or before this one's.
		const months = monthsSince(answer.since, now())
		const firstYear = answer.years[0]

		if (range.type === "year" && firstYear !== undefined && !answer.years.includes(range.year)) {
			pick({ type: "year", year: Math.max(firstYear, Math.min(range.year, thisYear)) })
		} else if (range.type === "month" && answer.since !== null && !months.includes(range.month)) {
			pick({ type: "month", month: range.month < months.at(-1)! ? months.at(-1)! : months[0]! })
		}
	}

	on(root, "click", ".btr-insights-toggle", (ev) => {
		const id = ev.currentTarget.dataset["section"] ?? ""

		if (!tables.delete(id)) {
			tables.add(id)
		}

		draw()
	})

	// Charts are drawn to the pixel, so they're drawn again when the page is resized.
	let frame = 0
	const resized = new ResizeObserver(() => {
		cancelAnimationFrame(frame)
		frame = requestAnimationFrame(() => {
			if (Math.abs(usableWidth() - width) > RESIZE_SLACK) {
				draw()
			}
		})
	})
	resized.observe(root)
	host.signal.addEventListener("abort", () => resized.disconnect(), { once: true })

	ui.onScanChange(host.userId, () => void load(), host.signal)
	void load()
}
