import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { formatNumber, must } from "@/util"
import { WEEKDAYS } from "@/features/spending/insightsDates"

// Hand-drawn SVG charts for the Insights tab. Colours come from money.css, by series.

const SVG = "http://www.w3.org/2000/svg"

export type SeriesColor = "first" | "second" | "third" | "context"

export interface Series {
	label: string
	color: SeriesColor
}

export interface Tick {
	at: number
	label: string
}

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

/** Full numbers under 10,000 and compact ones past it, with one style per axis. */
const axisFormat = (max: number) => (value: number) =>
	Math.abs(max) >= 10_000 ? compact.format(value) : formatNumber(Math.round(value))

const NICE_STEPS = [1, 2, 2.5, 5, 10] as const

/** About count round ticks from min to max. */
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

/** A dip below zero smaller than a step gets only the room it needs. */
export const valueScale = (min: number, max: number): { ticks: number[]; low: number; high: number } => {
	const ticks = niceTicks(min, max)
	const low = must(ticks[0], "tick")
	const step = (ticks[1] ?? 1) - low

	if (min < 0 && -min < step) {
		const above = ticks.filter((tick) => tick >= 0)
		return {
			ticks: above,
			low: -must(niceTicks(0, -min, 1).at(-1), "tick"),
			high: must(above.at(-1), "tick"),
		}
	}

	return { ticks, low, high: must(ticks.at(-1), "tick") }
}

/** The one tooltip a chart shows, kept inside its holder. */
export const createTip = (holder: HTMLElement) => {
	const tip = html`<div class="btr-insights-chart-tip" role="status" hidden></div>`
	holder.append(tip)

	return {
		/** x and y are relative to the from chart. */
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
					const key = req(line, ".btr-insights-chart-key")

					if (row.color) {
						key.dataset["color"] = row.color
					} else {
						key.remove()
					}

					req(line, ".btr-insights-chart-tip-value").append(row.value)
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

/** Picking a stretch of a chart by dragging across it, or with Shift and the arrow keys then Enter. */
export interface Brush {
	/** From and to are in the chart's own units: x values on a line chart, indexes on bars and days. */
	tipAt(from: number, to: number): TipContent
	pick(from: number, to: number): void
}

interface KeyPick {
	show(from: number, to: number): void
	pick(from: number, to: number): void
	clear(): void
}

/** Arrow keys move a highlight, so keyboard users get what hovering shows. Shift picks a stretch. */
const keyboard = (
	root: Element,
	count: number,
	show: (index: number) => void,
	hide: () => void,
	row = 1,
	across = 1,
	picking?: KeyPick,
) => {
	let index = -1
	let anchor = -1

	const stopPicking = () => {
		anchor = -1
		picking?.clear()
	}

	on(root, "keydown", (ev: KeyboardEvent) => {
		if (picking && anchor >= 0 && (ev.key === "Enter" || ev.key === "Escape")) {
			ev.preventDefault()
			const [from, to] = [Math.min(anchor, index), Math.max(anchor, index)]
			stopPicking()

			if (ev.key === "Enter") {
				picking.pick(from, to)
			} else {
				show(index)
			}

			return
		}

		const moves: Record<string, number> = {
			ArrowRight: across,
			ArrowLeft: -across,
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
		const from = index < 0 ? (move > 0 ? 0 : count - 1) : index
		index = Math.min(count - 1, Math.max(0, index < 0 ? from : index + move))

		if (picking && ev.shiftKey) {
			anchor = anchor < 0 ? from : anchor
			picking.show(Math.min(anchor, index), Math.max(anchor, index))
			return
		}

		stopPicking()
		show(index)
	})
	on(root, "blur", () => {
		index = -1
		stopPicking()
		hide()
	})
}

// How far a press moves before it's a drag rather than a click or a tap.
const DRAG_START = 6

/** Dragging across an SVG chart's plot. Hovering pauses during a drag. */
const svgBrush = (
	root: SVGSVGElement,
	frame: Frame,
	brush: Brush,
	tip: Tip,
	/** The chart's unit at a point across the plot, from the chart's left. */
	unitAt: (x: number) => number,
	/** Where a stretch's edges are drawn, from the chart's left. */
	edges: (from: number, to: number) => readonly [number, number],
	onStart: () => void,
) => {
	const band = svg(
		"rect",
		{ y: frame.top, height: plotHeight(frame), class: "btr-insights-chart-pick" },
		root,
	)
	band.style.display = "none"
	root.classList.add("btr-insights-brush")
	let start: { x: number; pointer: number } | null = null
	let dragging = false

	const showSpan = (a: number, b: number) => {
		const [from, to] = [Math.min(a, b), Math.max(a, b)]
		const [left, right] = edges(from, to)
		band.setAttribute("x", String(left))
		band.setAttribute("width", String(Math.max(1, right - left)))
		band.style.display = ""
		tip.show(brush.tipAt(from, to), root, (left + right) / 2, frame.top)
	}

	const clear = () => {
		band.style.display = "none"
	}

	const plotX = (ev: PointerEvent) =>
		Math.min(
			frame.width - frame.right,
			Math.max(frame.left, ev.clientX - root.getBoundingClientRect().left),
		)

	const end = (ev: PointerEvent, picked: boolean) => {
		if (start?.pointer !== ev.pointerId) {
			return
		}

		const was = dragging
		const [a, b] = [unitAt(start.x), unitAt(plotX(ev))]
		start = null
		dragging = false
		clear()

		if (was) {
			tip.hide()
		}

		if (was && picked) {
			brush.pick(Math.min(a, b), Math.max(a, b))
		}
	}

	on(root, "pointerdown", (ev: PointerEvent) => {
		if (ev.button === 0) {
			start = { x: plotX(ev), pointer: ev.pointerId }
			dragging = false
		}
	})
	on(root, "pointermove", (ev: PointerEvent) => {
		if (start?.pointer !== ev.pointerId) {
			return
		}

		const x = plotX(ev)

		if (!dragging) {
			if (Math.abs(x - start.x) < DRAG_START) {
				return
			}

			dragging = true
			root.setPointerCapture(ev.pointerId)
			onStart()
		}

		showSpan(unitAt(start.x), unitAt(x))
	})
	on(root, "pointerup", (ev: PointerEvent) => end(ev, true))
	on(root, "pointercancel", (ev: PointerEvent) => end(ev, false))

	return { dragging: () => dragging, show: showSpan, clear }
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
	/** In x values. */
	brush?: Brush
}

const nearest = (xs: readonly number[], value: number): number => {
	let low = 0
	let high = xs.length - 1

	while (low < high) {
		const mid = (low + high) >> 1

		if (must(xs[mid], "x") < value) {
			low = mid + 1
		} else {
			high = mid
		}
	}

	return low > 0 && value - must(xs[low - 1], "x") < must(xs[low], "x") - value ? low - 1 : low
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
	const xAt = (index: number) => must(chart.xs[index], "x")

	// The context line first, so the one that matters is drawn over it.
	for (const line of chart.series.toReversed()) {
		const points: [number, number][] = []

		for (const [index, value] of line.values.entries()) {
			if (!Number.isNaN(value)) {
				points.push([x(xAt(index)), y(value)])
			}
		}

		const start = points[0]
		const end = points.at(-1)

		if (!start || !end) {
			continue
		}

		const path = pathOf(points, !!line.step)

		if (line.area) {
			const base = y(Math.max(0, yMin))
			svg(
				"path",
				{
					d: `${path}V${base}H${start[0].toFixed(1)}Z`,
					class: "btr-insights-chart-area",
					"data-color": line.color,
				},
				root,
			)
		}

		svg("path", { d: path, class: "btr-insights-chart-line", "data-color": line.color }, root)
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
	const dots = chart.series.map((line) => ({
		line,
		dot: svg(
			"circle",
			{ r: 4, class: "btr-insights-chart-dot", "data-color": line.color, display: "none" },
			root,
		),
	}))

	const show = (index: number) => {
		const at = x(xAt(index))
		cross.setAttribute("x1", String(at))
		cross.setAttribute("x2", String(at))
		cross.style.display = ""
		let top = frame.height

		for (const { line, dot } of dots) {
			// NaN is a gap in the line.
			const value = line.values[index] ?? NaN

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
		dots.forEach(({ dot }) => dot.setAttribute("display", "none"))
		chart.tip.hide()
	}

	const valueAt = (at: number) => x0 + ((at - frame.left) / plotWidth(frame)) * (x1 - x0)
	const brush = chart.brush
	const picking =
		brush && svgBrush(root, frame, brush, chart.tip, valueAt, (from, to) => [x(from), x(to)], hide)

	on(root, "pointermove", (ev: PointerEvent) => {
		if (!picking?.dragging()) {
			show(nearest(chart.xs, valueAt(ev.clientX - root.getBoundingClientRect().left)))
		}
	})
	on(root, "pointerleave", () => {
		if (!picking?.dragging()) {
			hide()
		}
	})
	keyboard(
		root,
		chart.xs.length,
		show,
		hide,
		1,
		1,
		brush && picking
			? {
					show: (from, to) => {
						hide()
						picking.show(xAt(from), xAt(to))
					},
					pick: (from, to) => brush.pick(xAt(from), xAt(to)),
					clear: picking.clear,
				}
			: undefined,
	)

	return root
}

export interface BarChart {
	width: number
	height: number
	label: string
	/** One group per x with a value per series. An empty label leaves naming to the tooltip and table. */
	groups: readonly { label: string; values: readonly number[] }[]
	series: readonly Series[]
	tip: Tip
	tipAt(index: number): TipContent
	/** In group indexes, both ends included. */
	brush?: Brush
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
	const yMax = must(yTicks.at(-1), "tick")
	const format = axisFormat(yMax)
	const frame = frameOf(chart.width, chart.height, yTicks.map(format))
	const y = (value: number) => frame.top + (1 - value / yMax) * plotHeight(frame)
	const band = plotWidth(frame) / Math.max(1, chart.groups.length)
	const count = chart.series.length
	// Narrow groups keep more of their room for the bars than for the gaps between them.
	const gap = Math.min(BAR_GAP, band * 0.04)
	const barWidth = Math.max(1, Math.min(BAR_MAX, (band * 0.7 - gap * (count - 1)) / count))
	const groupWidth = barWidth * count + gap * (count - 1)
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
						d: barPath(left + series * (barWidth + gap), barWidth, base, top),
						class: "btr-insights-chart-bar",
						"data-color": must(chart.series[series], "series").color,
					},
					root,
				)
			}
		}
	}

	const show = (index: number) => {
		const group = chart.groups[index]

		if (!group) {
			return
		}

		hover.setAttribute("x", String(frame.left + band * index))
		hover.setAttribute("width", String(band))
		hover.style.display = ""
		const top = Math.min(...group.values.map(y))
		chart.tip.show(chart.tipAt(index), root, frame.left + band * (index + 0.5), top)
	}

	const hide = () => {
		hover.style.display = "none"
		chart.tip.hide()
	}

	const last = chart.groups.length - 1
	const groupAt = (at: number) => Math.floor((at - frame.left) / band)
	const brush = chart.brush
	const picking =
		brush &&
		svgBrush(
			root,
			frame,
			brush,
			chart.tip,
			(at) => Math.min(last, Math.max(0, groupAt(at))),
			(from, to) => [frame.left + band * from, frame.left + band * (to + 1)],
			hide,
		)

	on(root, "pointermove", (ev: PointerEvent) => {
		if (picking?.dragging()) {
			return
		}

		const index = groupAt(ev.clientX - root.getBoundingClientRect().left)

		if (index >= 0 && index <= last) {
			show(index)
		} else {
			hide()
		}
	})
	on(root, "pointerleave", () => {
		if (!picking?.dragging()) {
			hide()
		}
	})
	keyboard(
		root,
		chart.groups.length,
		show,
		hide,
		1,
		1,
		brush && picking
			? {
					show: (from, to) => {
						hide()
						picking.show(from, to)
					},
					pick: (from, to) => brush.pick(from, to),
					clear: picking.clear,
				}
			: undefined,
	)

	return root
}

export interface HeatMap {
	label: string
	rows: readonly string[]
	columns: readonly string[]
	labelEvery: number
	/** Indexed by row times columns plus column. */
	values: readonly number[]
	scale?: HeatScale
	tip: Tip
	tipAt(index: number): TipContent
}

export const HEAT_STEPS = 5
// Past this many columns the cells are too thin for a full gap between them.
const DENSE_COLUMNS = 40

/** Root spreads out amounts where one big one would leave the rest in the lightest step. */
export type HeatScale = "linear" | "root"

/** The step a value falls in. 0 is for no value at all. */
export const heatStep = (
	value: number,
	max: number,
	scale: HeatScale = "linear",
	steps = HEAT_STEPS,
): number => {
	if (value <= 0 || max <= 0) {
		return 0
	}

	const share = scale === "root" ? Math.sqrt(value / max) : value / max
	return Math.max(1, Math.ceil(share * steps))
}

export const heatMap = (chart: HeatMap): HTMLElement => {
	const max = Math.max(0, ...chart.values)
	const root = html`<div class="btr-insights-heat" role="img" tabindex="0"></div>`
	root.setAttribute("aria-label", chart.label)
	root.style.setProperty("--btr-insights-heat-columns", String(chart.columns.length))
	root.classList.toggle("btr-dense", chart.columns.length > DENSE_COLUMNS)

	const cells: HTMLElement[] = []

	for (const [row, rowLabel] of chart.rows.entries()) {
		const label = html`<span class="btr-insights-heat-row text-caption-small content-muted"
			>${rowLabel}</span
		>`
		label.title = rowLabel
		root.append(label)

		for (let column = 0; column < chart.columns.length; column++) {
			const index = row * chart.columns.length + column
			const cell = html`<span class="btr-insights-heat-cell"></span>`
			cell.dataset["step"] = String(heatStep(chart.values[index] ?? 0, max, chart.scale))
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

// About how wide a character of a 12px label is.
const CHAR_WIDTH = 7

/** Text cut to fit a width, or nothing when too little of it would show. */
const fitText = (text: string, room: number): string => {
	const chars = Math.floor(room / CHAR_WIDTH)
	return text.length <= chars ? text : chars < 4 ? "" : `${text.slice(0, chars - 1).trimEnd()}…`
}

export interface Calendar {
	width: number
	label: string
	/** Local midnight of the first day. */
	from: number
	/** Days the grid covers. Days past the last value are yet to come. */
	length: number
	values: readonly number[]
	/** Monday first. */
	weekdays: readonly string[]
	monthLabel(at: number): string
	tip: Tip
	tipAt(index: number): TipContent
	/** In day indexes, both ends included. */
	brush?: Brush
}

const CALENDAR_CELL = 16
const CALENDAR_MIN_CELL = 6
const CALENDAR_GAP = 3
const CALENDAR_LABELS = 36

/** A year of days, a column for each week from Monday, darker for more. */
export const calendar = (chart: Calendar): HTMLElement => {
	const first = new Date(chart.from)
	const offset = (first.getDay() + 6) % WEEKDAYS
	const weeks = Math.ceil((offset + chart.length) / WEEKDAYS)
	const cell = Math.max(
		CALENDAR_MIN_CELL,
		Math.min(CALENDAR_CELL, Math.floor((chart.width - CALENDAR_LABELS) / weeks) - CALENDAR_GAP),
	)
	const max = Math.max(0, ...chart.values)
	const root = html`<div class="btr-insights-calendar" role="img" tabindex="0"></div>`
	root.setAttribute("aria-label", chart.label)
	root.style.setProperty("--btr-insights-calendar-weeks", String(weeks))
	root.style.setProperty("--btr-insights-calendar-cell", `${cell}px`)

	const place = (element: HTMLElement, column: number, row: number) => {
		element.style.gridColumn = String(column + 2)
		element.style.gridRow = String(row + 2)
		root.append(element)
	}

	// Only Monday, Wednesday and Friday are labelled.
	for (const [day, name] of chart.weekdays.entries()) {
		if (day % 2 === 0 && day < WEEKDAYS - 1) {
			place(
				html`<span class="btr-insights-heat-row text-caption-small content-muted">${name}</span>`,
				-1,
				day,
			)
		}
	}

	const cells: HTMLElement[] = []

	for (const [index, value] of chart.values.entries()) {
		const at = new Date(first.getFullYear(), first.getMonth(), first.getDate() + index)
		const column = Math.floor((offset + index) / WEEKDAYS)

		if (at.getDate() === 1 || index === 0) {
			const month = html`<span class="btr-insights-calendar-month text-caption-small content-muted"
				>${chart.monthLabel(at.getTime())}</span
			>`
			place(month, column, -1)
		}

		const square = html`<span class="btr-insights-heat-cell"></span>`
		square.dataset["step"] = String(heatStep(value, max, "root"))
		square.dataset["index"] = String(index)
		cells.push(square)
		place(square, column, (offset + index) % WEEKDAYS)
	}

	let shown: HTMLElement | null = null

	const show = (index: number) => {
		const square = cells[index]

		if (!square) {
			return
		}

		shown?.classList.remove("btr-hover")
		square.classList.add("btr-hover")
		shown = square
		chart.tip.show(chart.tipAt(index), square, square.offsetWidth / 2, square.offsetHeight / 2)
	}

	const hide = () => {
		shown?.classList.remove("btr-hover")
		shown = null
		chart.tip.hide()
	}

	const brush = chart.brush
	let picked: HTMLElement[] = []
	let start: { index: number; x: number; y: number; pointer: number } | null = null
	let dragging = false

	const showSpan = (picking: Brush, a: number, b: number) => {
		const [from, to] = [Math.min(a, b), Math.max(a, b)]
		picked.forEach((square) => square.classList.remove("btr-picked"))
		picked = cells.slice(from, to + 1)
		picked.forEach((square) => square.classList.add("btr-picked"))
		const end = cells[b]
		hide()

		if (end) {
			chart.tip.show(picking.tipAt(from, to), end, end.offsetWidth / 2, end.offsetHeight / 2)
		}
	}

	const clearSpan = () => {
		picked.forEach((square) => square.classList.remove("btr-picked"))
		picked = []
	}

	// A touch keeps its events on the cell it started on, so the cell under it is looked up.
	const indexAt = (ev: PointerEvent) => {
		const cell = document
			.elementFromPoint(ev.clientX, ev.clientY)
			?.closest<HTMLElement>(".btr-insights-heat-cell")
		return cell && root.contains(cell) ? Number(cell.dataset["index"]) : null
	}

	const end = (ev: PointerEvent, pick: boolean) => {
		if (start?.pointer !== ev.pointerId) {
			return
		}

		const from = start.index
		const to = dragging ? (indexAt(ev) ?? from) : from
		const was = dragging
		start = null
		dragging = false
		clearSpan()

		if (was) {
			chart.tip.hide()
		}

		if (was && pick && brush) {
			brush.pick(Math.min(from, to), Math.max(from, to))
		}
	}

	if (brush) {
		root.classList.add("btr-insights-brush")

		on(root, "pointerdown", ".btr-insights-heat-cell", (ev) => {
			if (ev.button === 0) {
				const index = Number(ev.currentTarget.dataset["index"])
				start = { index, x: ev.clientX, y: ev.clientY, pointer: ev.pointerId }
				dragging = false
			}
		})
		on(root, "pointermove", (ev: PointerEvent) => {
			if (start?.pointer !== ev.pointerId) {
				return
			}

			if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_START) {
				return
			}

			const index = indexAt(ev)

			if (index !== null) {
				if (!dragging) {
					dragging = true
					root.setPointerCapture(ev.pointerId)
				}

				showSpan(brush, start.index, index)
			}
		})
		on(root, "pointerup", (ev: PointerEvent) => end(ev, true))
		on(root, "pointercancel", (ev: PointerEvent) => end(ev, false))
	}

	on(root, "pointerover", ".btr-insights-heat-cell", (ev) => {
		if (!dragging) {
			show(Number(ev.currentTarget.dataset["index"]))
		}
	})
	on(root, "pointerleave", () => {
		if (!dragging) {
			hide()
		}
	})
	keyboard(
		root,
		cells.length,
		show,
		hide,
		1,
		WEEKDAYS,
		brush
			? {
					show: (from, to) => showSpan(brush, from, to),
					pick: (from, to) => brush.pick(from, to),
					clear: clearSpan,
				}
			: undefined,
	)

	return root
}

export interface SankeyNode {
	label: string
	value: number
	color: SeriesColor
	link?: string | null
}

/** The pool in the middle is the one node that isn't on a side. */
export type SankeySide = "sources" | "pool" | "targets"

export interface Sankey {
	width: number
	label: string
	/** Both sides add up to the same. */
	sources: readonly SankeyNode[]
	targets: readonly SankeyNode[]
	amount(value: number): string
	tip: Tip
	tipAt(side: SankeySide, index: number): TipContent
}

// The pool is thin, so hovering it has some room either side.
const POOL_HIT = 24

const NODE_WIDTH = 10
const NODE_GAP = 10
// Two lines of label, the name then the amount, centred on the node.
const LABEL_ROW = 32
// Height of all the flows together, not counting room for labels.
const SANKEY_FLOW = 240
const SANKEY_PAD = 4
const LABEL_SPACE = 8

/** Node tops down a side, spaced so each label has a row of its own beside its node. */
const stackNodes = (sizes: readonly number[]): { tops: number[]; height: number } => {
	const tops: number[] = []
	let top = 0

	for (const [index, size] of sizes.entries()) {
		const before = sizes[index - 1]
		top =
			before === undefined
				? Math.max(0, (LABEL_ROW - size) / 2)
				: top + before + Math.max(NODE_GAP, LABEL_ROW - (before + size) / 2)
		tops.push(top)
	}

	const last = sizes.at(-1) ?? 0
	return { tops, height: (tops.at(-1) ?? 0) + last + Math.max(0, (LABEL_ROW - last) / 2) }
}

const ribbonPath = (x0: number, y0: number, x1: number, y1: number, height: number): string => {
	const mid = (x0 + x1) / 2
	return (
		`M${x0},${y0}C${mid},${y0} ${mid},${y1} ${x1},${y1}` +
		`V${y1 + height}C${mid},${y1 + height} ${mid},${y0 + height} ${x0},${y0 + height}Z`
	)
}

/** Where amounts came from, pooled in the middle, and where they went. */
export const sankey = (chart: Sankey): SVGSVGElement => {
	const sides = [chart.sources, chart.targets] as const
	const total = Math.max(1, ...sides.map((nodes) => nodes.reduce((sum, node) => sum + node.value, 0)))
	const scale = SANKEY_FLOW / total
	const stacks = sides.map((nodes) => ({
		nodes,
		stack: stackNodes(nodes.map((node) => node.value * scale)),
	}))
	const height = Math.max(SANKEY_FLOW, ...stacks.map(({ stack }) => stack.height)) + SANKEY_PAD * 2
	const longest = Math.max(
		...sides.flatMap((nodes) =>
			nodes.map((node) => Math.max(node.label.length, chart.amount(node.value).length)),
		),
	)
	const room = Math.min(chart.width * 0.3, longest * CHAR_WIDTH + LABEL_SPACE * 2)
	const middle = (chart.width - NODE_WIDTH) / 2
	const across = {
		sources: room,
		pool: middle,
		targets: chart.width - room - NODE_WIDTH,
	} satisfies Record<SankeySide, number>
	const pooledTop = (height - SANKEY_FLOW) / 2
	const root = chartElement(chart.width, height, chart.label)
	const parts: { side: SankeySide; index: number; group: SVGGElement; x: number; y: number }[] = []

	for (const [sideIndex, { nodes, stack }] of stacks.entries()) {
		const side: SankeySide = sideIndex ? "targets" : "sources"

		// Between the two sides, so the arrow keys go left to right.
		if (side === "targets") {
			const pool = svg("g", { class: "btr-insights-sankey-node btr-insights-sankey-pool" }, root)
			pool.dataset["part"] = String(parts.length)
			svg(
				"rect",
				{
					x: middle + NODE_WIDTH / 2 - POOL_HIT / 2,
					y: pooledTop,
					width: POOL_HIT,
					height: SANKEY_FLOW,
					fill: "transparent",
				},
				pool,
			)
			svg(
				"rect",
				{
					x: middle,
					y: pooledTop,
					width: NODE_WIDTH,
					height: SANKEY_FLOW,
					rx: 2,
					class: "btr-insights-chart-bar",
					"data-color": "context",
				},
				pool,
			)
			parts.push({ side: "pool", index: 0, group: pool, x: middle + NODE_WIDTH, y: height / 2 })
		}

		const x = across[side]
		const offset = (height - stack.height) / 2
		const label = side === "sources" ? x - LABEL_SPACE : x + NODE_WIDTH + LABEL_SPACE
		let into = pooledTop

		for (const [index, node] of nodes.entries()) {
			const size = node.value * scale
			const top = offset + must(stack.tops[index], "node top")
			const group = svg("g", { class: "btr-insights-sankey-node", "data-color": node.color }, root)
			group.dataset["part"] = String(parts.length)
			svg(
				"path",
				{
					d:
						side === "sources"
							? ribbonPath(x + NODE_WIDTH, top, middle, into, size)
							: ribbonPath(middle + NODE_WIDTH, into, x, top, size),
					class: "btr-insights-sankey-ribbon",
				},
				group,
			)
			svg(
				"rect",
				{
					x,
					y: top,
					width: NODE_WIDTH,
					height: Math.max(1, size),
					rx: 2,
					class: "btr-insights-chart-bar",
				},
				group,
			)
			const text = svg(
				"text",
				{
					x: label,
					y: top + size / 2,
					class: "btr-insights-chart-label",
					"text-anchor": side === "sources" ? "end" : "start",
				},
				node.link ? svg("a", { href: node.link, class: "btr-insights-sankey-link" }, group) : group,
			)
			svg("tspan", { x: label, dy: "-0.3em", class: "btr-insights-sankey-name" }, text).textContent =
				fitText(node.label, room - LABEL_SPACE)
			svg("tspan", { x: label, dy: "1.25em" }, text).textContent = chart.amount(node.value)
			parts.push({ side, index, group, x: side === "sources" ? x + NODE_WIDTH : x, y: top + size / 2 })
			into += size
		}
	}

	let shown: SVGGElement | null = null

	const show = (index: number) => {
		const part = parts[index]

		if (!part) {
			return
		}

		shown?.classList.remove("btr-hover")
		part.group.classList.add("btr-hover")
		shown = part.group
		chart.tip.show(chart.tipAt(part.side, part.index), root, part.x, part.y)
	}

	const hide = () => {
		shown?.classList.remove("btr-hover")
		shown = null
		chart.tip.hide()
	}

	on(root, "pointerover", ".btr-insights-sankey-node", (ev) =>
		show(Number(ev.currentTarget.dataset["part"])),
	)
	on(root, "pointerleave", hide)
	keyboard(root, parts.length, show, hide)

	return root
}

export interface Rect {
	x: number
	y: number
	width: number
	height: number
}

/** Boxes for values, biggest first, as close to square as they can be (Bruls, Huizing and van Wijk). */
export const squarify = (values: readonly number[], box: Rect): Rect[] => {
	const total = values.reduce((sum, value) => sum + Math.max(0, value), 0)
	const rects: Rect[] = values.map(() => ({ x: box.x, y: box.y, width: 0, height: 0 }))

	if (total <= 0 || box.width <= 0 || box.height <= 0) {
		return rects
	}

	const areas = values.map((value) => (Math.max(0, value) / total) * box.width * box.height)
	let { x, y, width, height } = box
	let row: { index: number; area: number }[] = []

	const worst = (cells: readonly { area: number }[], side: number) => {
		const sum = cells.reduce((all, cell) => all + cell.area, 0)
		const most = Math.max(...cells.map((cell) => cell.area))
		const least = Math.min(...cells.map((cell) => cell.area))
		return Math.max((side * side * most) / (sum * sum), (sum * sum) / (side * side * least))
	}

	const lay = (cells: readonly { index: number; area: number }[]) => {
		const sum = cells.reduce((all, cell) => all + cell.area, 0)
		const tall = width >= height
		const thickness = sum / (tall ? height : width)
		let along = tall ? y : x

		for (const { index, area } of cells) {
			const length = area / thickness
			rects[index] = tall
				? { x, y: along, width: thickness, height: length }
				: { x: along, y, width: length, height: thickness }
			along += length
		}

		if (tall) {
			x += thickness
			width -= thickness
		} else {
			y += thickness
			height -= thickness
		}
	}

	for (const [index, area] of areas.entries()) {
		if (area <= 0) {
			continue
		}

		const side = Math.min(width, height)

		if (row.length && worst([...row, { area }], side) > worst(row, side)) {
			lay(row)
			row = []
		}

		row.push({ index, area })
	}

	if (row.length) {
		lay(row)
	}

	return rects
}

export interface TreeNode<N> {
	key: string
	name: string
	robux: number
	/** Biggest first. */
	children?: readonly N[]
}

export interface Treemap<N extends TreeNode<N>> {
	width: number
	height: number
	label: string
	root: N
	/** Keys from the root to the box zoomed into. */
	path: readonly string[]
	/** The first step of the way back out. */
	rootName: string
	amount(value: number): string
	tip: Tip
	tipAt(node: N, parent: N): TipContent
	/** A node's page, linked from the path above, as clicking a box zooms instead. */
	linkOf(node: N): string | null
	onZoom(path: readonly string[]): void
}

const TREE_HEAD = 22
const TREE_INSET = 1
const TREE_PAD = 3
// Smaller boxes than this show what's in them only on zooming in.
const TREE_NEST_WIDTH = 56
const TREE_NEST_HEIGHT = TREE_HEAD + 28
const TREE_LINE = 16
// Fewer than the calendar's, as each needs a label colour that reads on it.
const TREE_STEPS = 4

const insetBy = (rect: Rect, by: number): Rect => ({
	x: rect.x + by,
	y: rect.y + by,
	width: Math.max(0, rect.width - by * 2),
	height: Math.max(0, rect.height - by * 2),
})

/** Skips boxes holding a single box, which would only frame it. */
const throughSingles = <N extends TreeNode<N>>(node: N, nodes: N[]): N => {
	let at = node

	while (at.children?.length === 1) {
		const only = at.children[0]

		if (!only?.children?.length) {
			break
		}

		at = only
		nodes.push(at)
	}

	return at
}

/** Boxes sized by amount with their contents nested inside. A click zooms in and the path above zooms out. */
export const treemap = <N extends TreeNode<N>>(chart: Treemap<N>): HTMLElement => {
	const holder = html`<div class="btr-insights-tree">
		<nav class="btr-insights-tree-path text-caption-medium content-muted" aria-label="Zoomed into"></nav>
	</div>`
	const nav = req(holder, "nav")
	let drawn: SVGSVGElement | null = null

	const zoom = (keys: readonly string[], focus = false) => {
		const nodes = [chart.root]
		let last = chart.root

		for (const key of keys) {
			const next = last.children?.find((child) => child.key === key)

			if (!next) {
				break
			}

			nodes.push(next)
			last = next
		}

		const at = throughSingles(last, nodes)
		const path = nodes.slice(1).map((node) => node.key)
		// A box with one box in it is passed through on the way in, so it's no stop on the way out.
		const stops = nodes.flatMap((node, depth) =>
			depth < nodes.length - 1 && node.children?.length === 1 ? [] : [depth],
		)
		chart.onZoom(path)
		nav.replaceChildren()

		for (const [depth, node] of nodes.entries()) {
			const name = depth ? node.name : chart.rootName

			if (depth) {
				nav.append(html`<span aria-hidden="true">›</span>`)
			}

			if (depth === nodes.length - 1 || !stops.includes(depth)) {
				const link = depth ? chart.linkOf(node) : null
				const text = link
					? html`<a class="btr-spending-link text-link" href="${link}">${name}</a>`
					: html`<span>${name}</span>`

				if (depth === nodes.length - 1) {
					text.classList.toggle("content-default", !link)
					text.setAttribute("aria-current", "true")
				}

				nav.append(text)
			} else {
				const button = html`<button type="button" class="btn-link btr-insights-tree-up">
					${name}
				</button>`
				on(button, "click", () => zoom(path.slice(0, depth), true))
				nav.append(button)
			}
		}

		const out = stops.at(-2)
		const next = draw(at, path, out === undefined ? null : path.slice(0, out))
		drawn?.replaceWith(next)

		if (!drawn) {
			holder.append(next)
		}

		drawn = next

		if (focus) {
			next.focus()
		}
	}

	const draw = (focus: N, path: readonly string[], out: readonly string[] | null): SVGSVGElement => {
		const root = chartElement(chart.width, chart.height, chart.label)
		const groups = focus.children ?? []
		const boxes = squarify(
			groups.map((group) => group.robux),
			{ x: 0, y: 0, width: chart.width, height: chart.height },
		)
		const hits: { node: N; parent: N; mark: SVGRectElement; into: string[] | null }[] = []
		const tops: number[] = []

		const hit = (mark: SVGRectElement, node: N, parent: N, into: string[] | null) => {
			mark.dataset["hit"] = String(hits.length)

			if (into) {
				mark.dataset["zoom"] = ""
			}

			hits.push({ node, parent, mark, into })
		}

		// Shaded once all are drawn, by the biggest of them.
		const shaded: { robux: number; marks: SVGElement[] }[] = []

		const leaf = (node: N, parent: N, box: Rect, into: string[] | null, parentOf: SVGElement) => {
			const mark = svg("rect", { ...box, rx: 3, class: "btr-insights-tree-leaf" }, parentOf)
			const marks: SVGElement[] = [mark]
			hit(mark, node, parent, into)
			shaded.push({ robux: node.robux, marks })
			const name = box.height >= TREE_LINE + 2 ? fitText(node.name, box.width - 12) : ""

			if (name) {
				const text = svg(
					"text",
					{ x: box.x + 6, y: box.y + 15, class: "btr-insights-tree-label" },
					parentOf,
				)
				marks.push(text)
				text.textContent = name

				if (box.height >= TREE_LINE * 2 + 4) {
					svg(
						"tspan",
						{ x: box.x + 6, dy: TREE_LINE, class: "btr-insights-tree-amount" },
						text,
					).textContent = fitText(chart.amount(node.robux), box.width - 12)
				}
			}
		}

		for (const [index, group] of groups.entries()) {
			const box = insetBy(must(boxes[index], "box"), TREE_INSET)

			if (box.width < 1 || box.height < 1) {
				continue
			}

			tops.push(hits.length)

			const nodes: N[] = [group]
			const inner = throughSingles(group, nodes)
			const into = nodes.map((node) => node.key)
			const layer = svg("g", {}, root)

			if (!inner.children?.length || box.width < TREE_NEST_WIDTH || box.height < TREE_NEST_HEIGHT) {
				leaf(group, focus, box, group.children?.length ? into : null, layer)
				continue
			}

			hit(svg("rect", { ...box, rx: 4, class: "btr-insights-tree-group" }, layer), group, focus, into)

			const amount = chart.amount(group.robux)
			const head = svg("text", { x: box.x + 6, y: box.y + 15, class: "btr-insights-tree-head" }, layer)
			const nameRoom = box.width - 12 - (amount.length + 2) * CHAR_WIDTH
			const name = fitText(group.name, nameRoom)
			head.textContent = name || fitText(group.name, box.width - 12)

			if (name) {
				svg("tspan", { class: "btr-insights-tree-amount", dx: 8 }, head).textContent = amount
			}

			const area: Rect = {
				x: box.x + TREE_PAD,
				y: box.y + TREE_HEAD,
				width: box.width - TREE_PAD * 2,
				height: box.height - TREE_HEAD - TREE_PAD,
			}
			const children = inner.children

			for (const [childIndex, rect] of squarify(
				children.map((child) => child.robux),
				area,
			).entries()) {
				const child = must(children[childIndex], "child")
				const childBox = insetBy(rect, TREE_INSET)

				if (childBox.width >= 1 && childBox.height >= 1) {
					leaf(child, inner, childBox, child.children?.length ? [...into, child.key] : into, layer)
				}
			}
		}

		const most = Math.max(0, ...shaded.map((entry) => entry.robux))

		for (const { robux, marks } of shaded) {
			const step = String(Math.max(1, heatStep(robux, most, "root", TREE_STEPS)))
			marks.forEach((mark) => mark.setAttribute("data-step", step))
		}

		let shown: SVGRectElement | null = null
		let current = -1

		const show = (hit: number) => {
			const found = hits[hit]

			if (!found) {
				return
			}

			shown?.classList.remove("btr-hover")
			found.mark.classList.add("btr-hover")
			shown = found.mark
			const box = found.mark.getBBox()
			chart.tip.show(
				chart.tipAt(found.node, found.parent),
				root,
				box.x + box.width / 2,
				box.y + Math.min(box.height / 2, 24),
			)
		}

		const hide = () => {
			shown?.classList.remove("btr-hover")
			shown = null
			current = -1
			chart.tip.hide()
		}

		on(root, "pointerover", "[data-hit]", (ev) => show(Number(ev.currentTarget.dataset["hit"])))
		on(root, "pointerleave", hide)
		on(root, "click", "[data-hit]", (ev) => {
			const into = hits[Number(ev.currentTarget.dataset["hit"])]?.into

			if (into) {
				chart.tip.hide()
				zoom([...path, ...into])
			}
		})
		on(root, "keydown", (ev: KeyboardEvent) => {
			const into = hits[tops[current] ?? -1]?.into

			if (ev.key === "Enter" && into) {
				ev.preventDefault()
				zoom([...path, ...into], true)
			} else if ((ev.key === "Escape" || ev.key === "Backspace") && out) {
				ev.preventDefault()
				zoom(out, true)
			}
		})
		keyboard(
			root,
			tops.length,
			(index) => {
				const top = tops[index]

				if (top !== undefined) {
					current = index
					show(top)
				}
			},
			hide,
		)

		return root
	}

	zoom(chart.path)
	return holder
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

/** Names with a bar for their share of the biggest, with their values shown. */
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
		req(item, ".btr-rank-note").append(entry.note)
		const name = req(item, ".btr-rank-name")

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
		req(item, ".btr-rank-value").append(amount(entry.value))

		const bar = req(item, ".btr-rank-bar")
		bar.dataset["color"] = color
		bar.style.width = `${Math.max(1, (barOf(entry) / max) * 100)}%`
		list.append(item)
	}

	return list
}

/** The same numbers as a chart, for screen readers and anyone who'd rather read them. */
export const dataTable = (
	headers: readonly string[],
	rows: readonly (readonly (Node | string)[])[],
	/** Columns of names before the numbers. */
	names = 1,
) => {
	const table = html`<table class="table btr-insights-table">
		<thead>
			<tr></tr>
		</thead>
		<tbody></tbody>
	</table>`
	const head = req(table, "tr")
	const body = req(table, "tbody")

	for (const [index, header] of headers.entries()) {
		head.append(html`<th class="${index >= names ? "amount" : ""}">${header}</th>`)
	}

	for (const row of rows) {
		const line = document.createElement("tr")

		for (const [index, cell] of row.entries()) {
			const td = document.createElement("td")
			td.className = index >= names ? "amount" : ""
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
		const swatch = req(item, ".btr-insights-chart-swatch")
		swatch.dataset["color"] = entry.color
		swatch.dataset["shape"] = shape
		list.append(item)
	}

	return list
}
