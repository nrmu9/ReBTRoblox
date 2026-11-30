import { html } from "@/dom/html"
import { findAll, req } from "@/dom/query"
import { FLAG_VIEWBOX, flagParts } from "@/features/servers/flags"
import { iconClass, type Icon } from "@/ui/types"

// Drawn previews of the spotlight features: made up people and numbers, hidden from screen readers.

const SVG = "http://www.w3.org/2000/svg"

const SHIRTS = ["#335fff", "#e5603a", "#00a86b", "#8b5cf6", "#e5489c", "#6b7280"] as const

/** A blocky Roblox head and shirt on a faint wash of the shirt's colour. */
const avatar = (look: number) => {
	const shirt = SHIRTS[look % SHIRTS.length]
	return html<SVGSVGElement>`<svg class="btr-wn-avatar" viewBox="0 0 40 40">
		<rect width="40" height="40" fill="${shirt}" fill-opacity="0.18" />
		<path d="M7 40v-6a6 6 0 0 1 6-6h14a6 6 0 0 1 6 6v6z" fill="${shirt}" />
		<rect x="12" y="7" width="16" height="17" rx="5" fill="#f5c84c" />
		<circle cx="17" cy="14.5" r="1.4" fill="#232527" />
		<circle cx="23" cy="14.5" r="1.4" fill="#232527" />
		<path
			d="M16.5 18.5q3.5 2.8 7 0"
			fill="none"
			stroke="#232527"
			stroke-width="1.3"
			stroke-linecap="round"
		/>
	</svg>`
}

const icon = (name: Icon) => html`<span class="${iconClass(name, "small")} btr-wn-icon"></span>`

const flag = (code: string) => {
	const svg = html<SVGSVGElement>`<svg
		class="btr-wn-flag"
		viewBox="${FLAG_VIEWBOX}"
		preserveAspectRatio="none"
	></svg>`

	for (const [paint, d, width] of flagParts(code) ?? []) {
		const path = document.createElementNS(SVG, "path")
		path.setAttribute("d", d)
		path.setAttribute(width ? "stroke" : "fill", paint)

		if (width) {
			path.setAttribute("fill", "none")
			path.setAttribute("stroke-width", String(width))
		}

		svg.append(path)
	}

	return svg
}

/** Roblox has no signal icon on every page, so it is drawn. */
const signal = () =>
	html<SVGSVGElement>`<svg class="btr-wn-icon" viewBox="0 0 12 12">
		<path d="M1 8.5h2v2.5H1zM5 5.5h2v5.5H5zM9 2h2v9H9z" fill="currentColor" />
	</svg>`

/** A grey stand-in for a line of text, this many pixels wide. */
const line = (width: number) => {
	const element = html`<span class="btr-wn-line"></span>`
	element.style.width = `${width}px`
	return element
}

/** Robux at the end of each fortnight, out of 100. */
const BALANCE = [
	44, 44, 47, 66, 64, 26, 22, 15, 8, 20, 22, 26, 9, 6, 54, 8, 50, 36, 86, 50, 46, 49, 24, 26, 30, 52, 51,
	47, 34,
]

/** The point the tooltip shows. */
const TIP = 22

const CHART_WIDTH = 300
const CHART_HEIGHT = 96

const chartX = (index: number) => (index / (BALANCE.length - 1)) * CHART_WIDTH
const chartY = (value: number) => CHART_HEIGHT - 4 - (value / 100) * (CHART_HEIGHT - 8)

const balancePath = () =>
	BALANCE.reduce(
		(path, value, index) =>
			index
				? `${path}H${chartX(index).toFixed(1)}V${chartY(value).toFixed(1)}`
				: `M0 ${chartY(value).toFixed(1)}`,
		"",
	)

const insights = () => {
	const path = balancePath()
	const element = html`<div class="btr-wn-window btr-wn-insights">
		<div class="btr-wn-tabs">
			<span>Spending</span>
			<span>Revenue</span>
			<span class="btr-wn-on">Insights</span>
		</div>
		<div class="btr-wn-tiles">
			<div class="btr-wn-tile">
				<span class="btr-wn-label">Spent this year</span>
				<span class="btr-wn-value"><span class="btr-wn-robux"></span>12,480</span>
			</div>
			<div class="btr-wn-tile">
				<span class="btr-wn-label">Against last year</span>
				<span class="btr-wn-value btr-wn-good">−18%</span>
			</div>
			<div class="btr-wn-tile">
				<span class="btr-wn-label">Busiest day</span>
				<span class="btr-wn-value">Saturday</span>
			</div>
		</div>
		<div class="btr-wn-chart">
			<svg viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}" preserveAspectRatio="none">
				<path
					class="btr-wn-grid"
					d="M0 24.5H${CHART_WIDTH}M0 48.5H${CHART_WIDTH}M0 72.5H${CHART_WIDTH}"
				/>
				<path class="btr-wn-area" d="${path}V${CHART_HEIGHT}H0z" />
				<path class="btr-wn-trend" d="${path}" />
			</svg>
			<span class="btr-wn-dot"></span>
			<span class="btr-wn-tip">
				<span class="btr-wn-label">Sep 17</span>
				<span class="btr-wn-value"><span class="btr-wn-robux"></span>2,378</span>
			</span>
		</div>
	</div>`

	for (const robux of findAll(element, ".btr-wn-robux")) {
		robux.replaceWith(icon("regular-robux"))
	}

	const left = `${(chartX(TIP) / CHART_WIDTH) * 100}%`
	const dot = req(element, ".btr-wn-dot")
	dot.style.left = left
	dot.style.top = `${(chartY(BALANCE[TIP] ?? 0) / CHART_HEIGHT) * 100}%`
	req(element, ".btr-wn-tip").style.left = `calc(${left} - 10px)`

	return element
}

const REGIONS = [
	{ code: "DE", city: "Frankfurt", ping: 40 },
	{ code: "FR", city: "Paris", ping: 52 },
	{ code: "US", city: "New York", ping: 110 },
	{ code: "JP", city: "Tokyo", ping: 230 },
] as const

const servers = () => {
	const element = html`<div class="btr-wn-servers">
		<div class="btr-wn-window btr-wn-server">
			<div class="btr-wn-faces"><span class="btr-wn-more">+22</span></div>
			<span class="btr-wn-strong">27 of 35 people max</span>
			<span class="btr-wn-meta btr-wn-uptime"></span>
			<span class="btr-wn-meta btr-wn-version"></span>
			<span class="btr-wn-fill"><span></span></span>
			<span class="btr-wn-chips"></span>
			<span class="btr-wn-button">Join</span>
		</div>
		<div class="btr-wn-window btr-wn-regions">
			<span class="btr-wn-button btr-wn-emphasis"><span class="btr-wn-play-icon"></span>Play</span>
			<ul class="btr-wn-region-list"></ul>
		</div>
	</div>`

	req(element, ".btr-wn-faces").prepend(avatar(0), avatar(1), avatar(2))

	req(element, ".btr-wn-uptime").append(icon("regular-clock"), "5h 38m")
	req(element, ".btr-wn-version").append(icon("regular-tag"), "Version 1830")

	const chips = req(element, ".btr-wn-chips")
	const chip = (...children: (Node | string)[]) => {
		const element = html`<span class="btr-wn-tag"></span>`
		element.append(...children)
		return element
	}
	chips.append(chip(signal(), "100%"), chip("40ms"), chip(flag("DE"), "Frankfurt"))

	req(element, ".btr-wn-play-icon").replaceWith(icon("filled-play-large"))

	const list = req(element, ".btr-wn-region-list")

	for (const [index, region] of REGIONS.entries()) {
		const row = html`<li class="${index ? "" : "btr-wn-on"}">
			<span class="btr-wn-city">${region.city}</span>
			<span class="btr-wn-ping">${region.ping}ms</span>
		</li>`
		row.prepend(flag(region.code))
		list.append(row)
	}

	return element
}

const instantJoin = () => {
	const element = html`<div class="btr-wn-join">
		<div class="btr-wn-window btr-wn-profile">
			<div class="btr-wn-person">
				<span class="btr-wn-name">builderman</span>
				<span class="btr-wn-label">@builderman</span>
				<span class="btr-wn-status">Online</span>
			</div>
			<div class="btr-wn-actions">
				<span class="btr-wn-button">Message</span>
				<span class="btr-wn-button btr-wn-emphasis btr-wn-pulse"></span>
			</div>
		</div>
		<div class="btr-wn-window btr-wn-toast">
			<span class="btr-wn-spinner"></span>
			<span class="btr-wn-toast-text">
				<span class="btr-wn-strong">Waiting for builderman</span>
				<span class="btr-wn-label">You'll join the moment a spot opens</span>
			</span>
		</div>
	</div>`

	req(element, ".btr-wn-profile").prepend(avatar(0))
	req(element, ".btr-wn-pulse").append(icon("filled-play-large"))
	return element
}

const requestCard = (look: number, name: string, facts: readonly string[]) => {
	const card = html`<div class="btr-wn-window btr-wn-request">
		<div class="btr-wn-person">
			<span class="btr-wn-name">${name}</span>
		</div>
		<div class="btr-wn-actions">
			<span class="btr-wn-button btr-wn-outline">Ignore</span>
			<span class="btr-wn-button btr-wn-contrast">Accept</span>
		</div>
	</div>`

	const person = req(card, ".btr-wn-person")
	req(person, ".btr-wn-name").append(icon("filled-verified-check"))
	person.append(...facts.map((fact) => html`<span class="btr-wn-label">${fact}</span>`))
	card.prepend(avatar(look))
	return card
}

const requests = () => {
	const element = html`<div class="btr-wn-requests">
		<div class="btr-wn-chips">
			<span class="btr-wn-chip">Newest first</span>
			<span class="btr-wn-chip btr-wn-on">Mutual friends</span>
			<span class="btr-wn-chip btr-wn-on">Verified</span>
		</div>
	</div>`

	element.append(
		requestCard(3, "Shedletsky", ["Sent 4 days ago", "From an experience", "3 mutual friends"]),
		requestCard(1, "erik.cassel", ["Sent Nov 14", "From search", "1 mutual friend"]),
	)
	return element
}

/** Friends in the bulk drawing, by whether they are picked and how long their name is. */
const PICKS = [
	{ selected: false, name: 48 },
	{ selected: true, name: 60 },
	{ selected: true, name: 44 },
	{ selected: false, name: 56 },
	{ selected: true, name: 50 },
	{ selected: false, name: 40 },
] as const

const bulk = () => {
	const picked = PICKS.filter((pick) => pick.selected).length
	const element = html`<div class="btr-wn-bulk">
		<div class="btr-wn-bar">
			<span class="btr-wn-strong">${picked} friends selected</span>
			<span class="btr-wn-button btr-wn-alert">Unfriend ${picked}</span>
		</div>
		<div class="btr-wn-picks"></div>
	</div>`

	const picks = req(element, ".btr-wn-picks")

	for (const [index, { selected, name }] of PICKS.entries()) {
		const pick = html`<div class="btr-wn-window btr-wn-pick ${selected ? "btr-wn-on" : ""}">
			<span class="btr-wn-check"></span>
			<span class="btr-wn-pick-text"></span>
		</div>`

		if (selected) {
			req(pick, ".btr-wn-check").append(icon("regular-check"))
		}

		req(pick, ".btr-wn-pick-text").append(line(name), line(30))
		pick.prepend(avatar(index + 2))
		picks.append(pick)
	}

	return element
}

/** In the order they are shown; the first gets the wide card. */
const ILLUSTRATIONS = { insights, servers, instantJoin, requests, bulk } satisfies Record<
	string,
	() => HTMLElement
>

export type Spotlight = keyof typeof ILLUSTRATIONS

export const SPOTLIGHT_ORDER = Object.keys(ILLUSTRATIONS) as Spotlight[]

export const illustrate = (spotlight: Spotlight): HTMLElement => ILLUSTRATIONS[spotlight]()
