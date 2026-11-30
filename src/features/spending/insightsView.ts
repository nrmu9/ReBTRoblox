import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { backgroundScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import { formatNumber } from "@/util"
import type { GroupTotal } from "@/features/spending/data"
import type { ListKind } from "@/features/spending/breakdown"
import type { BalancePoint, InsightsRange } from "@/features/spending/history"
import {
	DAYS_IN_YEAR,
	changeText,
	HOURS,
	WEEKDAYS,
	dayIndex,
	robuxIn,
	type MonthFlow,
} from "@/features/spending/insightsDates"
import type { InsightsAnswer } from "@/features/spending/insightsSource"
import {
	barChart,
	createTip,
	dataTable,
	heatMap,
	HEAT_STEPS,
	legend,
	lineChart,
	rankList,
	type RankEntry,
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
const RESIZE_SLACK = 4

const isRange = (value: unknown): value is InsightsRange => {
	const range = value as InsightsRange | null
	return (
		range?.type === "last12" ||
		range?.type === "all" ||
		(range?.type === "year" && Number.isSafeInteger(range.year))
	)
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
	const { highlights, first, received, range } = data
	const none = "None"

	return [
		tile("Spent", ui.robuxAmount(highlights.spent.robux), ui.purchasesText(highlights.spent.count)),
		tile("Received", ui.robuxAmount(received.robux), "Bought, Premium, earned and sent to you"),
		tile(
			"Each month",
			rounded(highlights.perMonth),
			`On average, over ${range.months.length === 1 ? "1 month" : `${range.months.length} months`}`,
		),
		tile("Each purchase", highlights.spent.count ? rounded(highlights.perPurchase) : none, "On average"),
		tile(
			"Biggest purchase",
			highlights.biggest ? ui.robuxAmount(highlights.biggest.robux) : none,
			highlights.biggest
				? `${highlights.biggest.name} · ${ui.formatDay(highlights.biggest.at)}`
				: "Nothing bought in this time",
		),
		tile(
			"Biggest day",
			highlights.biggestDay ? ui.robuxAmount(highlights.biggestDay.robux) : none,
			highlights.biggestDay
				? `${ui.formatDay(highlights.biggestDay.at)} · ${ui.purchasesText(highlights.biggestDay.count)}`
				: "Nothing bought in this time",
		),
		tile(
			"Busiest month",
			highlights.busiestMonth ? ui.robuxAmount(highlights.busiestMonth.robux) : none,
			highlights.busiestMonth
				? `${ui.formatPeriod(highlights.busiestMonth.month)} · ${ui.purchasesText(highlights.busiestMonth.count)}`
				: "Nothing bought in this time",
		),
		tile(
			"First purchase",
			first ? ui.formatDay(first.at) : none,
			first ? `${first.name} · ${formatNumber(first.robux)} Robux` : "You haven't bought anything yet",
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
	})

	const explain = [
		notes.pending
			? `${formatNumber(notes.pending)} Robux still pending from sales are left out until Roblox releases them.`
			: "",
		data.sales
			? "Sales count from the day they were made, though Roblox may hold their Robux for a few days."
			: "",
		notes.cutoff !== null
			? `Starts on ${ui.formatDay(notes.cutoff)}, as Roblox doesn't let all of your older history be read.`
			: "",
		lowest < 0
			? "It dips below zero, so some Robux that left your account, like Robux you sent to others, aren't in your history."
			: "",
	]

	return {
		id: "balance",
		title: "Balance",
		subtitle: `Your Robux at the end of each day, worked out back from the ${formatNumber(balance.robux)} you have now`,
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

const FLOW_SERIES = [
	{ label: "Spent", color: "first" },
	{ label: "Received", color: "second" },
] as const

const monthTip = (flow: MonthFlow): TipContent => ({
	title: ui.formatPeriod(flow.month),
	rows: [
		{
			color: "first",
			label: `Spent, ${ui.purchasesText(flow.purchases)}`,
			value: ui.robuxAmount(flow.spent),
		},
		{ color: "second", label: "Received", value: ui.robuxAmount(robuxIn(flow)) },
		...(flow.out ? [{ color: null, label: "Cashed out or sent", value: ui.robuxAmount(flow.out) }] : []),
	],
})

const emptySection = (id: string, title: string, text: string): Section => ({
	id,
	title,
	chart: html`<p class="text-body-medium content-muted margin-none">${text}</p>`,
})

const monthsSection = (data: InsightsAnswer, width: number, tip: Tip): Section => {
	const months = data.months
	const everyOther = months.length * MONTH_ROOM > width
	const many = months.length > 24

	if (!months.some((flow) => flow.spent || robuxIn(flow))) {
		return emptySection("months", "Each month", "Nothing spent or received in this time")
	}

	return {
		id: "months",
		title: "Each month",
		subtitle: "Robux you spent, and Robux you bought, got with Premium, earned or were sent",
		legend: legend(FLOW_SERIES, "bar"),
		chart: barChart({
			width,
			height: CHART_HEIGHT,
			label: "Robux spent and received each month",
			series: FLOW_SERIES,
			groups: months.map((flow, index) => {
				const [year = "", month = ""] = flow.month.split("-")
				const january = month === "01"
				const label = many
					? january
						? year
						: ""
					: everyOther && index % 2
						? ""
						: january && index > 0
							? year
							: monthLabel(flow.month)
				return { label, values: [flow.spent, robuxIn(flow)] }
			}),
			tip,
			tipAt: (index) => monthTip(months[index]!),
		}),
		table: () =>
			dataTable(
				["Month", "Spent", "Received", "Cashed out or sent", "Purchases"],
				months.map((flow) => [
					ui.formatPeriod(flow.month),
					ui.robuxAmount(flow.spent),
					ui.robuxAmount(robuxIn(flow)),
					ui.robuxAmount(flow.out),
					formatNumber(flow.purchases),
				]),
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

const timesAmount = (count: number): Node => document.createTextNode(`×${formatNumber(count)}`)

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
	note: (entry: GroupTotal) => string,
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
			value: by === "count" ? entry.count : entry.robux,
			icon,
		}
	})

	const part = html`<section class="btr-insights-list">
		<h3 class="text-title-medium content-default margin-none">${title}</h3>
	</section>`
	part.append(
		rows.length
			? rankList(rows, color, by === "count" ? timesAmount : ui.robuxAmount)
			: html`<p class="text-body-small content-muted margin-none">Nothing in this time</p>`,
	)
	host.showIcons(list, images)
	return part
}

const timesText = (entry: GroupTotal) => (entry.count > 1 ? `×${formatNumber(entry.count)}` : "")

const weekSection = (data: InsightsAnswer, tip: Tip): Section => {
	const monday = new Date(2024, 0, 8)
	const days = Array.from({ length: WEEKDAYS }, (_, day) =>
		new Date(monday.getTime() + day * 864e5).toLocaleDateString(undefined, { weekday: "short" }),
	)
	const longDays = Array.from({ length: WEEKDAYS }, (_, day) =>
		new Date(monday.getTime() + day * 864e5).toLocaleDateString(undefined, { weekday: "long" }),
	)
	const hours = Array.from({ length: HOURS }, (_, hour) =>
		new Date(2024, 0, 7, hour).toLocaleTimeString(undefined, { hour: "numeric" }),
	)
	const { count, robux } = data.week
	const scale = html`<div class="btr-heat-scale text-caption-medium content-muted">
		Fewer<span class="btr-heat-steps"></span>More
	</div>`

	for (let step = 1; step <= HEAT_STEPS; step++) {
		const swatch = html`<span class="btr-heat-cell"></span>`
		swatch.dataset["step"] = String(step)
		scale.querySelector(".btr-heat-steps")!.append(swatch)
	}

	return {
		id: "week",
		title: "When you buy",
		subtitle: "Purchases by day of the week and hour, in your time zone",
		legend: scale,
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
		note: source.key === "premium" ? `${source.count} months` : "",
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

const render = (host: InsightsHost, data: InsightsAnswer, width: number, tables: Set<string>) => {
	const parts: HTMLElement[] = []
	const chartHolder = html`<div class="btr-insights-charts"></div>`
	const tip = createTip(chartHolder)

	if (data.notes.scanning) {
		parts.push(
			html`<p class="text-body-medium content-muted margin-none">
				Still reading your transaction history, so some of it is missing for now
			</p>`,
		)
	}

	if (!data.years.length) {
		parts.push(
			html`<p class="text-body-medium content-muted margin-none">
				Nothing in your transaction history yet
			</p>`,
		)
		return parts
	}

	const tiles = html`<div class="btr-insights-tiles"></div>`
	tiles.append(...tilesOf(data))
	parts.push(tiles)

	const sections = [
		balanceSection(data, width, tip),
		monthsSection(data, width, tip),
		compareSection(data, width, tip),
	]

	for (const section of sections) {
		if (section) {
			chartHolder.append(sectionElement(section, tables))
		}
	}

	parts.push(chartHolder)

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
		topList(
			host,
			"Most bought",
			top.mostBought,
			"item",
			(entry) => `${formatNumber(entry.robux)} Robux`,
			"first",
			"count",
		),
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
			: html`<p class="text-body-small content-muted margin-none">Nothing in this time</p>`,
	)
	lists.append(types)
	parts.push(lists)

	const week = html`<div class="btr-insights-charts"></div>`
	const weekTip = createTip(week)
	week.append(sectionElement(weekSection(data, weekTip), tables))
	parts.push(week)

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

	if (data.sold.length) {
		const revenue = html`<div class="btr-insights-lists"></div>`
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
		parts.push(revenue)
	}

	return parts
}

const rangeControls = () =>
	html`<div class="btr-insights-controls">
		<div class="btr-insights-modes" role="group" aria-label="Time">
			<button type="button" class="btr-insights-mode" data-range="last12">12 months</button>
			<button type="button" class="btr-insights-mode" data-range="year">Years</button>
			<button type="button" class="btr-insights-mode" data-range="all">All time</button>
		</div>
		<div class="btr-insights-years">
			<button type="button" class="btr-insights-step" data-step="-1" aria-label="Previous year">
				<span class="icon-left-16x16"></span>
			</button>
			<span class="btr-insights-year"></span>
			<button type="button" class="btr-insights-step" data-step="1" aria-label="Next year">
				<span class="icon-right-16x16"></span>
			</button>
		</div>
	</div>`

export const showInsights = (host: InsightsHost): void => {
	ui = host.ui
	const remembered = btrLocalStorage.getItem<unknown>(RANGE_KEY)
	const thisYear = new Date().getFullYear()
	let range: InsightsRange = isRange(remembered) ? remembered : { type: "last12" }
	let data: InsightsAnswer | null = null
	let drawn = ""
	let asked = 0
	let width = 0
	const tables = new Set<string>()

	const controls = rangeControls()
	const root = html`<div class="btr-insights">
		<p class="text-body-medium content-muted margin-none">Loading...</p>
	</div>`
	host.controls.replaceChildren(controls)
	host.holder.replaceChildren(root)

	const renderControls = () => {
		for (const button of controls.querySelectorAll<HTMLElement>("[data-range]")) {
			button.setAttribute("aria-pressed", String(button.dataset["range"] === range.type))
		}

		const years = controls.querySelector<HTMLElement>(".btr-insights-years")!
		const firstYear = data?.years[0] ?? thisYear
		years.hidden = range.type !== "year"

		if (range.type === "year") {
			controls.querySelector(".btr-insights-year")!.textContent = String(range.year)
			controls.querySelector<HTMLButtonElement>("[data-step='-1']")!.disabled = range.year <= firstYear
			controls.querySelector<HTMLButtonElement>("[data-step='1']")!.disabled = range.year >= thisYear
		}
	}

	const draw = () => {
		width = root.clientWidth

		if (data && width) {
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
			root.replaceChildren(
				html`<p class="text-body-medium content-system-alert margin-none">
					Couldn't read your history
				</p>`,
			)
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

		// A year remembered from another account's history, or before this one's.
		const firstYear = answer.years[0]

		if (range.type === "year" && firstYear !== undefined && !answer.years.includes(range.year)) {
			pick({ type: "year", year: Math.max(firstYear, Math.min(range.year, thisYear)) })
		}
	}

	const pick = (next: InsightsRange) => {
		range = next
		btrLocalStorage.setItem(RANGE_KEY, range)
		void load()
	}

	on(controls, "click", "[data-range]", (ev) => {
		const type = ev.currentTarget.dataset["range"]

		if (type === range.type) {
			return
		}

		pick(type === "year" ? { type, year: thisYear } : type === "all" ? { type } : { type: "last12" })
	})
	on(controls, "click", ".btr-insights-step", (ev) => {
		if (range.type === "year") {
			pick({ type: "year", year: range.year + Number(ev.currentTarget.dataset["step"]) })
		}
	})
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
			if (Math.abs(root.clientWidth - width) > RESIZE_SLACK) {
				draw()
			}
		})
	})
	resized.observe(root)
	host.signal.addEventListener("abort", () => resized.disconnect(), { once: true })

	ui.onScanChange(host.userId, () => void load(), host.signal)
	void load()
}
