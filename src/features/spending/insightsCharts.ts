import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { formatNumber, must } from "@/util"

// Hand-drawn SVG charts for the Insights tab. Colours come from money.css, by series.

const SVG = "http://www.w3.org/2000/svg"

export type SeriesColor = "first" | "second" | "context"

export interface Series {
	label: string
	color: SeriesColor
}

export interface Tick {
	at: number
	label: string
}

/** What a tooltip shows: a heading, then a value per series. */
export interface TipContent {
	title: string
	rows: { color: SeriesColor | null; label: string; value: Node | string }[]
}

const svg = <K extends keyof SVGElementTagNameMap>(
	tag: K,
	attrs: Record<string, string | number>,
	parent?: Element,
): SVGElementTagNameMap[K] => {
	const element = document.createElementNS(SVG, tag)

	for (const [name, value] of Object.entries(attrs)) {
		element.setAttribute(name, String(value))
	}

	parent?.append(element)
	return element
}

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 })

/** In full under 10,000, compact past it, one style per axis. */
const axisFormat = (max: number) => (value: number) =>
	Math.abs(max) >= 10_000 ? compact.format(value) : formatNumber(Math.round(value))

const NICE_STEPS = [1, 2, 2.5, 5, 10] as const

/** Round ticks from min to max, about count of them. */
export const niceTicks = (min: number, max: number, count = 4): number[] => {
	if (max <= min) {
		max = min + 1
	}

	const rough = (max - min) / count
	const power = 10 ** Math.floor(Math.log10(rough))
	// Robux are whole, so a step is never less than one.
	const step = Math.max(1, power * (NICE_STEPS.find((nice) => nice * power >= rough) ?? 10))
	const ticks: number[] = []

	for (let tick = Math.floor(min / step) * step; tick < max + step; tick += step) {
		ticks.push(tick)

		if (tick >= max) {
			break
		}
	}

	return ticks
}

/** Ticks and the span they cover, where a dip smaller than a step gets just the room it needs below zero. */
export const valueScale = (min: number, max: number): { ticks: number[]; low: number; high: number } => {
	const ticks = niceTicks(min, max)
	const step = (ticks[1] ?? 1) - ticks[0]!

	if (min < 0 && -min < step) {
		const above = ticks.filter((tick) => tick >= 0)
		return { ticks: above, low: -niceTicks(0, -min, 1).at(-1)!, high: above.at(-1)! }
	}

	return { ticks, low: ticks[0]!, high: ticks.at(-1)! }
}

/** The one tooltip a chart shows, kept inside its holder. */
export const createTip = (holder: HTMLElement) => {
	const tip = html`<div class="btr-insights-chart-tip" role="status" hidden></div>`
	holder.append(tip)

	return {
		/** At x and y within the chart drawn in from. */
		show(content: TipContent, from: Element, x: number, y: number) {
			tip.replaceChildren(
				html`<div class="btr-insights-chart-tip-title text-caption-medium content-muted">
					${content.title}
				</div>`,
				...content.rows.map((row) => {
					const line = html`<div class="btr-insights-chart-tip-row">
						<span class="btr-insights-chart-key"></span>
						<span class="btr-insights-chart-tip-value text-label-medium content-default"></span>
						<span class="text-caption-medium content-muted">${row.label}</span>
					</div>`
					const key = line.firstElementChild as HTMLElement

					if (row.color) {
						key.dataset["color"] = row.color
					} else {
						key.remove()
					}

					line.querySelector(".btr-insights-chart-tip-value")!.append(row.value)
					return line
				}),
			)
			tip.hidden = false

			// Beside the point, flipped to the left near the right edge.
			const chart = from.getBoundingClientRect()
			const box = holder.getBoundingClientRect()
			const atX = chart.left - box.left + x
			const atY = chart.top - box.top + y
			const width = tip.offsetWidth
			const left = atX + 14 + width > box.width ? Math.max(0, atX - 14 - width) : atX + 14
			tip.style.left = `${left}px`
			tip.style.top = `${Math.max(0, atY - tip.offsetHeight / 2)}px`
		},
		hide() {
			tip.hidden = true
		},
	}
}

export type Tip = ReturnType<typeof createTip>

interface Frame {
	width: number
	height: number
	left: number
	right: number
	top: number
	bottom: number
}

const plotWidth = (frame: Frame) => frame.width - frame.left - frame.right
const plotHeight = (frame: Frame) => frame.height - frame.top - frame.bottom

const frameOf = (width: number, height: number, yLabels: readonly string[]): Frame => ({
	width,
	height,
	// Room for the longest y label, at about 7px a character.
	left: Math.max(28, Math.max(...yLabels.map((label) => label.length)) * 7 + 10),
	right: 8,
	top: 8,
	bottom: 24,
})

const drawYAxis = (root: SVGSVGElement, frame: Frame, ticks: readonly number[], y: (v: number) => number) => {
	const format = axisFormat(Math.max(...ticks.map(Math.abs)))

	for (const tick of ticks) {
		const at = Math.round(y(tick)) + 0.5
		svg(
			"line",
			{
				x1: frame.left,
				x2: frame.width - frame.right,
				y1: at,
				y2: at,
				class: tick === 0 ? "btr-insights-chart-baseline" : "btr-insights-chart-grid",
			},
			root,
		)
		svg(
			"text",
			{
				x: frame.left - 8,
				y: at,
				class: "btr-insights-chart-label",
				"text-anchor": "end",
				dy: "0.32em",
			},
			root,
		).textContent = format(tick)
	}
}

const drawXTicks = (root: SVGSVGElement, frame: Frame, ticks: readonly Tick[], x: (v: number) => number) => {
	for (const tick of ticks) {
		svg(
			"text",
			{
				x: x(tick.at),
				y: frame.height - 6,
				class: "btr-insights-chart-label",
				"text-anchor": "middle",
			},
			root,
		).textContent = tick.label
	}
}

const chartElement = (width: number, height: number, label: string) => {
	const root = svg("svg", {
		width,
		height,
		viewBox: `0 0 ${width} ${height}`,
		class: "btr-insights-chart content-muted",
		role: "img",
		"aria-label": label,
		tabindex: 0,
	})
	return root
}

/** Moves a highlight with the arrow keys, so a keyboard gets what hovering shows. */
const keyboard = (root: Element, count: number, show: (index: number) => void, hide: () => void, row = 1) => {
	let index = -1

	on(root, "keydown", (ev: KeyboardEvent) => {
		const moves: Record<string, number> = {
			ArrowRight: 1,
			ArrowLeft: -1,
			ArrowDown: row,
			ArrowUp: -row,
			Home: -count,
			End: count,
		}
		const move = moves[ev.key]

		if (move === undefined || !count) {
			return
		}

		ev.preventDefault()
		index = Math.min(count - 1, Math.max(0, index < 0 ? (move > 0 ? 0 : count - 1) : index + move))
		show(index)
	})
	on(root, "blur", () => {
		index = -1
		hide()
	})
}

export interface LineSeries extends Series {
	/** One per x, NaN where the line has no value. */
	values: readonly number[]
	/** Held flat until the next point, as a balance is. */
	step?: boolean
	area?: boolean
}

export interface LineChart {
	width: number
	height: number
	label: string
	xs: readonly number[]
	xDomain: readonly [number, number]
	xTicks: readonly Tick[]
	series: readonly LineSeries[]
	tip: Tip
	tipAt(index: number): TipContent
}

const nearest = (xs: readonly number[], value: number): number => {
	let low = 0
	let high = xs.length - 1

	while (low < high) {
		const mid = (low + high) >> 1

		if (xs[mid]! < value) {
			low = mid + 1
		} else {
			high = mid
		}
	}

	return low > 0 && value - xs[low - 1]! < xs[low]! - value ? low - 1 : low
}

const pathOf = (points: readonly [number, number][], step: boolean): string => {
	let path = ""
	let previous: [number, number] | null = null

	for (const point of points) {
		if (!previous) {
			path += `M${point[0].toFixed(1)},${point[1].toFixed(1)}`
		} else {
			path += step
				? `H${point[0].toFixed(1)}V${point[1].toFixed(1)}`
				: `L${point[0].toFixed(1)},${point[1].toFixed(1)}`
		}
		previous = point
	}

	return path
}

/** Lines over time, with a crosshair that snaps to the nearest x. */
export const lineChart = (chart: LineChart): SVGSVGElement => {
	const values = chart.series.flatMap((line) => line.values.filter((value) => !Number.isNaN(value)))
	const {
		ticks: yTicks,
		low: yMin,
		high: yMax,
	} = valueScale(Math.min(0, ...values), Math.max(1, ...values))
	const format = axisFormat(Math.max(...yTicks.map(Math.abs)))
	const frame = frameOf(chart.width, chart.height, yTicks.map(format))
	const [x0, x1] = chart.xDomain
	const x = (value: number) => frame.left + ((value - x0) / (x1 - x0 || 1)) * plotWidth(frame)
	const y = (value: number) => frame.top + (1 - (value - yMin) / (yMax - yMin || 1)) * plotHeight(frame)
	const root = chartElement(chart.width, chart.height, chart.label)

	drawYAxis(root, frame, yTicks, y)
	drawXTicks(root, frame, chart.xTicks, x)

	const ends: [SVGCircleElement, LineSeries][] = []

	// The context line first, so the one that matters is drawn over it.
	for (const line of chart.series.toReversed()) {
		const points: [number, number][] = []

		for (const [index, value] of line.values.entries()) {
			if (!Number.isNaN(value)) {
				points.push([x(chart.xs[index]!), y(value)])
			}
		}

		if (!points.length) {
			continue
		}

		const path = pathOf(points, !!line.step)

		if (line.area) {
			const base = y(Math.max(0, yMin))
			svg(
				"path",
				{
					d: `${path}V${base}H${points[0]![0].toFixed(1)}Z`,
					class: "btr-insights-chart-area",
					"data-color": line.color,
				},
				root,
			)
		}

		svg("path", { d: path, class: "btr-insights-chart-line", "data-color": line.color }, root)
		const end = points.at(-1)!
		ends.push([
			svg(
				"circle",
				{ cx: end[0], cy: end[1], r: 4, class: "btr-insights-chart-dot", "data-color": line.color },
				root,
			),
			line,
		])
	}

	const cross = svg(
		"line",
		{ y1: frame.top, y2: frame.height - frame.bottom, class: "btr-insights-chart-cross" },
		root,
	)
	cross.style.display = "none"
	const dots = chart.series.map((line) =>
		svg(
			"circle",
			{ r: 4, class: "btr-insights-chart-dot", "data-color": line.color, display: "none" },
			root,
		),
	)

	const show = (index: number) => {
		const at = x(chart.xs[index]!)
		cross.setAttribute("x1", String(at))
		cross.setAttribute("x2", String(at))
		cross.style.display = ""
		let top = frame.height

		for (const [series, line] of chart.series.entries()) {
			const value = line.values[index]!
			const dot = dots[series]!

			if (Number.isNaN(value)) {
				dot.setAttribute("display", "none")
				continue
			}

			dot.setAttribute("cx", String(at))
			dot.setAttribute("cy", String(y(value)))
			dot.removeAttribute("display")
			top = Math.min(top, y(value))
		}

		chart.tip.show(chart.tipAt(index), root, at, top)
	}

	const hide = () => {
		cross.style.display = "none"
		dots.forEach((dot) => dot.setAttribute("display", "none"))
		chart.tip.hide()
	}

	on(root, "pointermove", (ev: PointerEvent) => {
		const box = root.getBoundingClientRect()
		const value = x0 + ((ev.clientX - box.left - frame.left) / plotWidth(frame)) * (x1 - x0)
		show(nearest(chart.xs, value))
	})
	on(root, "pointerleave", hide)
	keyboard(root, chart.xs.length, show, hide)

	return root
}

export interface BarChart {
	width: number
	height: number
	label: string
	/** One group per x, each with a value per series; an empty label leaves it to the tooltip and table. */
	groups: readonly { label: string; values: readonly number[] }[]
	series: readonly Series[]
	tip: Tip
	tipAt(index: number): TipContent
}

const BAR_MAX = 24
const BAR_GAP = 2
const BAR_RADIUS = 4

/** A bar from the baseline, rounded only at its data end. */
const barPath = (left: number, width: number, base: number, top: number): string => {
	const radius = Math.min(BAR_RADIUS, width / 2, base - top)
	return (
		`M${left},${base}V${top + radius}` +
		`Q${left},${top} ${left + radius},${top}H${left + width - radius}` +
		`Q${left + width},${top} ${left + width},${top + radius}V${base}Z`
	)
}

/** Bars side by side in each group, sharing one baseline. */
export const barChart = (chart: BarChart): SVGSVGElement => {
	const max = Math.max(1, ...chart.groups.flatMap((group) => group.values))
	const yTicks = niceTicks(0, max)
	const format = axisFormat(yTicks.at(-1)!)
	const frame = frameOf(chart.width, chart.height, yTicks.map(format))
	const yMax = yTicks.at(-1)!
	const y = (value: number) => frame.top + (1 - value / yMax) * plotHeight(frame)
	const band = plotWidth(frame) / Math.max(1, chart.groups.length)
	const count = chart.series.length
	const barWidth = Math.max(1, Math.min(BAR_MAX, (band * 0.7 - BAR_GAP * (count - 1)) / count))
	const groupWidth = barWidth * count + BAR_GAP * (count - 1)
	const root = chartElement(chart.width, chart.height, chart.label)
	const base = y(0)

	drawYAxis(root, frame, yTicks, y)
	drawXTicks(
		root,
		frame,
		chart.groups.flatMap((group, index) => (group.label ? [{ at: index, label: group.label }] : [])),
		(index) => frame.left + band * (index + 0.5),
	)

	const hover = svg(
		"rect",
		{ y: frame.top, height: plotHeight(frame), class: "btr-insights-chart-band" },
		root,
	)
	hover.style.display = "none"

	for (const [index, group] of chart.groups.entries()) {
		const left = frame.left + band * index + (band - groupWidth) / 2

		for (const [series, value] of group.values.entries()) {
			if (value > 0) {
				const top = Math.min(y(value), base - 1)
				svg(
					"path",
					{
						d: barPath(left + series * (barWidth + BAR_GAP), barWidth, base, top),
						class: "btr-insights-chart-bar",
						"data-color": must(chart.series[series], "series").color,
					},
					root,
				)
			}
		}
	}

	const show = (index: number) => {
		hover.setAttribute("x", String(frame.left + band * index))
		hover.setAttribute("width", String(band))
		hover.style.display = ""
		const top = Math.min(...chart.groups[index]!.values.map(y))
		chart.tip.show(chart.tipAt(index), root, frame.left + band * (index + 0.5), top)
	}

	const hide = () => {
		hover.style.display = "none"
		chart.tip.hide()
	}

	on(root, "pointermove", (ev: PointerEvent) => {
		const box = root.getBoundingClientRect()
		const index = Math.floor((ev.clientX - box.left - frame.left) / band)

		if (index >= 0 && index < chart.groups.length) {
			show(index)
		} else {
			hide()
		}
	})
	on(root, "pointerleave", hide)
	keyboard(root, chart.groups.length, show, hide)

	return root
}

export interface HeatMap {
	label: string
	rows: readonly string[]
	columns: readonly string[]
	/** Which columns get a label. */
	labelEvery: number
	/** By row times columns plus column. */
	values: readonly number[]
	tip: Tip
	tipAt(index: number): TipContent
}

export const HEAT_STEPS = 5

/** Which of the steps a value falls in, 0 for none at all. */
export const heatStep = (value: number, max: number): number =>
	value <= 0 || max <= 0 ? 0 : Math.max(1, Math.ceil((value / max) * HEAT_STEPS))

/** A grid of cells, darker for more. */
export const heatMap = (chart: HeatMap): HTMLElement => {
	const max = Math.max(0, ...chart.values)
	const root = html`<div class="btr-insights-heat" role="img" tabindex="0"></div>`
	root.setAttribute("aria-label", chart.label)
	root.style.setProperty("--btr-insights-heat-columns", String(chart.columns.length))

	const cells: HTMLElement[] = []

	for (const [row, rowLabel] of chart.rows.entries()) {
		root.append(
			html`<span class="btr-insights-heat-row text-caption-small content-muted">${rowLabel}</span>`,
		)

		for (let column = 0; column < chart.columns.length; column++) {
			const index = row * chart.columns.length + column
			const cell = html`<span class="btr-insights-heat-cell"></span>`
			cell.dataset["step"] = String(heatStep(chart.values[index] ?? 0, max))
			cell.dataset["index"] = String(index)
			cells.push(cell)
			root.append(cell)
		}
	}

	root.append(html`<span></span>`)

	for (const [column, label] of chart.columns.entries()) {
		root.append(
			html`<span class="btr-insights-heat-column text-caption-small content-muted"
				>${column % chart.labelEvery ? "" : label}</span
			>`,
		)
	}

	let shown: HTMLElement | null = null

	const show = (index: number) => {
		const cell = cells[index]

		if (!cell) {
			return
		}

		shown?.classList.remove("btr-hover")
		cell.classList.add("btr-hover")
		shown = cell
		chart.tip.show(chart.tipAt(index), cell, cell.offsetWidth / 2, cell.offsetHeight / 2)
	}

	const hide = () => {
		shown?.classList.remove("btr-hover")
		shown = null
		chart.tip.hide()
	}

	on(root, "pointerover", ".btr-insights-heat-cell", (ev) =>
		show(Number(ev.currentTarget.dataset["index"])),
	)
	on(root, "pointerleave", hide)
	keyboard(root, cells.length, show, hide, chart.columns.length)

	return root
}

export interface RankEntry {
	name: string
	link: string | null
	/** Beside the name, such as how many times it was bought. */
	note: Node | string
	value: number
	/** The bar's length, when the list is ranked by something other than the value. */
	bar?: number
	icon?: HTMLImageElement
}

/** Names with a bar each for their share of the biggest, values in the open. */
export const rankList = (
	entries: readonly RankEntry[],
	color: SeriesColor,
	amount: (value: number) => Node,
): HTMLElement => {
	const barOf = (entry: RankEntry) => entry.bar ?? entry.value
	const max = Math.max(1, ...entries.map(barOf))
	const list = html`<ol class="btr-rank"></ol>`

	for (const entry of entries) {
		const item = html`<li class="btr-rank-item">
			<span class="btr-rank-name text-body-medium content-default"></span>
			<span class="btr-rank-note text-caption-medium content-muted"></span>
			<span class="btr-rank-value text-body-medium content-default"></span>
			<span class="btr-rank-track"><span class="btr-rank-bar"></span></span>
		</li>`
		item.querySelector(".btr-rank-note")!.append(entry.note)
		const name = item.querySelector(".btr-rank-name")!

		if (entry.icon) {
			const holder = html`<span class="btr-spending-icon btr-rank-icon"></span>`
			holder.append(entry.icon)
			item.prepend(holder)
			item.classList.add("btr-with-icon")
		}

		name.append(
			entry.link
				? html`<a class="btr-spending-link text-link" href="${entry.link}">${entry.name}</a>`
				: html`<span>${entry.name}</span>`,
		)
		name.setAttribute("title", entry.name)
		item.querySelector(".btr-rank-value")!.append(amount(entry.value))

		const bar = item.querySelector<HTMLElement>(".btr-rank-bar")!
		bar.dataset["color"] = color
		bar.style.width = `${Math.max(1, (barOf(entry) / max) * 100)}%`
		list.append(item)
	}

	return list
}

/** The same numbers as a chart, for screen readers and anyone who'd rather read them. */
export const dataTable = (headers: readonly string[], rows: readonly (readonly (Node | string)[])[]) => {
	const table = html`<table class="table btr-insights-table">
		<thead>
			<tr></tr>
		</thead>
		<tbody></tbody>
	</table>`
	const head = table.querySelector("tr")!
	const body = table.querySelector("tbody")!

	for (const [index, header] of headers.entries()) {
		head.append(html`<th class="${index ? "amount" : ""}">${header}</th>`)
	}

	for (const row of rows) {
		const line = document.createElement("tr")

		for (const [index, cell] of row.entries()) {
			const td = document.createElement("td")
			td.className = index ? "amount" : ""
			td.append(cell)
			line.append(td)
		}

		body.append(line)
	}

	return table
}

/** The legend: a swatch shaped like the mark, and the series' name in text colour. */
export const legend = (series: readonly Series[], shape: "bar" | "line") => {
	const list = html`<ul class="btr-insights-chart-legend"></ul>`

	for (const entry of series) {
		const item = html`<li class="text-caption-medium content-muted">
			<span class="btr-insights-chart-swatch"></span>${entry.label}
		</li>`
		const swatch = item.querySelector<HTMLElement>(".btr-insights-chart-swatch")!
		swatch.dataset["color"] = entry.color
		swatch.dataset["shape"] = shape
		list.append(item)
	}

	return list
}
