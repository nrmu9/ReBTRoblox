import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { backgroundScript } from "@/core/messaging"
import { delay, formatNumber, getJson } from "@/core/util"
import {
	byYear,
	itemTypeLabel,
	monthsOfYear,
	periodRange,
	type GroupTotal,
	type MonthTotal,
	type SpendRecord,
} from "@/feat/spending/data"
import {
	formatDay,
	formatPeriod,
	onScanChange,
	openDialog,
	purchasesText,
	robuxAmount,
	scanningText,
} from "@/feat/spending/ui"
import type { ScanStatus } from "@/feat/spending/data"

// Spending Breakdown under the transactions page's summary: a timeline of the
// Robux you spent, by month or by year, and what went to each creator and
// each experience, all from the shared transaction scan. Clicking a month or
// year shows only that time in the lists, and View purchases lists what you
// bought from one of them.

/** Rows each list shows at first, and adds with each Show more. */
const LIST_STEP = 5
/** Purchases a View purchases dialog shows at first, and adds with each Show more. */
const PURCHASE_STEP = 50

type Mode = "month" | "year"

interface State {
	userId: number
	mode: Mode
	year: number
	/** The month ("2025-03") or year ("2025") the lists are showing, or null for all time. */
	selected: string | null
	months: MonthTotal[]
	status: ScanStatus | null
}

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 })

// Thumbnails

const thumbnails = new Map<string, string>()

const THUMBNAIL_URLS = {
	User: (ids: string) =>
		`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids}&size=48x48&format=Png&isCircular=false`,
	Group: (ids: string) =>
		`https://thumbnails.roblox.com/v1/groups/icons?groupIds=${ids}&size=150x150&format=Png&isCircular=false`,
	Game: (ids: string) =>
		`https://thumbnails.roblox.com/v1/games/icons?universeIds=${ids}&size=50x50&format=Png&isCircular=false`,
}

type ThumbnailKind = keyof typeof THUMBNAIL_URLS

// Roblox answers Pending for a thumbnail it is still making; those are asked
// for again a few times, a little later each.
const THUMBNAIL_TRIES = 3
const THUMBNAIL_RETRY = 1500

/** Fills in each image of `kind` in `images` keyed by target id, a batch request for the ones not known yet. */
const loadThumbnails = async (kind: ThumbnailKind, images: Map<number, HTMLImageElement>) => {
	const show = () => {
		for (const [id, image] of images) {
			const url = thumbnails.get(`${kind}:${id}`)

			if (url && !image.src) {
				image.src = url
			}
		}
	}

	show()

	for (let attempt = 1; attempt <= THUMBNAIL_TRIES; attempt++) {
		const missing = [...images.keys()].filter((id) => !thumbnails.has(`${kind}:${id}`))

		if (!missing.length) {
			break
		}

		if (attempt > 1) {
			await delay(THUMBNAIL_RETRY * (attempt - 1))

			// Not asked again for a list that has since been drawn anew.
			if (!images.values().next().value?.isConnected) {
				break
			}
		}

		const json = await getJson(THUMBNAIL_URLS[kind](missing.join(",")))

		for (const item of json?.data ?? []) {
			if (typeof item?.imageUrl === "string" && item.imageUrl) {
				thumbnails.set(`${kind}:${item.targetId}`, item.imageUrl)
			}
		}

		show()
	}
}

// Links

const groupLink = (entry: GroupTotal, isCreator: boolean) =>
	isCreator
		? entry.type === "Group"
			? `https://www.roblox.com/communities/${entry.id}`
			: `https://www.roblox.com/users/${entry.id}/profile`
		: entry.placeId
			? `https://www.roblox.com/games/${entry.placeId}`
			: null

const ITEM_PAGES: Record<string, string> = {
	GamePass: "game-pass",
	Asset: "catalog",
	Bundle: "bundles",
}

const itemLink = (record: SpendRecord) => {
	const page = record.itemType && ITEM_PAGES[record.itemType]
	return page && record.itemId ? `https://www.roblox.com/${page}/${record.itemId}` : null
}

const nameLink = (name: string, url: string | null, className: string) =>
	url
		? html`<a class="${className} text-link" href="${url}">${name}</a>`
		: html`<span class="${className}">${name}</span>`

// View purchases

const openPurchases = async (state: State, entry: GroupTotal, isCreator: boolean) => {
	const range = state.selected ? periodRange(state.selected) : null
	const dialog = openDialog(entry.name)

	dialog.body.append(html`<p class="text-body-medium content-muted margin-none">Loading...</p>`)

	const purchases = await backgroundScript.ask("spendingPurchases", {
		userId: state.userId,
		creator: isCreator ? entry.key : undefined,
		universeId: isCreator ? undefined : entry.id,
		from: range?.from,
		to: range?.to,
	})

	if (!purchases) {
		dialog.body.replaceChildren(
			html`<p class="text-body-medium content-system-alert margin-none">
				Couldn't read your purchases
			</p>`,
		)
		return
	}

	const list = html`<ul class="btr-spend-purchases"></ul>`
	const more = html`<button type="button" class="btn-control-sm btr-spend-more">Show more</button>`
	let shown = 0

	const showMore = () => {
		for (const record of purchases.slice(shown, shown + PURCHASE_STEP)) {
			const item = html`<li class="btr-spend-purchase">
				<span class="btr-spend-purchase-text">
					<span class="btr-spend-purchase-name text-body-medium"></span>
					<span class="text-body-small content-muted"
						>${[
							record.itemType ? itemTypeLabel(record.itemType) : "",
							isCreator ? record.gameName : record.creatorName,
							formatDay(record.at),
						]
							.filter(Boolean)
							.join(" · ")}</span
					>
				</span>
			</li>`
			item.$req(".btr-spend-purchase-name").append(
				nameLink(record.itemName ?? "Unknown item", itemLink(record), "btr-spend-purchase-link"),
			)
			item.append(robuxAmount(record.robux))
			list.append(item)
		}

		shown += PURCHASE_STEP
		more.hidden = shown >= purchases.length
	}

	more.$on("click", showMore)
	showMore()

	const total = purchases.reduce((sum, record) => sum + record.robux, 0)
	const summary = html`<p class="btr-spend-purchases-total text-body-medium margin-none">
		${purchasesText(purchases.length)}${state.selected ? ` in ${formatPeriod(state.selected)}` : ""},
	</p>`
	summary.append(robuxAmount(total))

	dialog.body.replaceChildren(summary, list, more)
}

// The section

const sectionMarkup = () =>
	html`<div class="btr-spending">
		<div class="btr-spending-head">
			<h2 class="btr-spending-title">Spending</h2>
			<div class="btr-spending-controls">
				<div class="btr-spending-modes" role="group" aria-label="Group by">
					<button type="button" class="btr-spending-mode" data-mode="month">Months</button>
					<button type="button" class="btr-spending-mode" data-mode="year">Years</button>
				</div>
				<div class="btr-spending-years">
					<button type="button" class="btr-spending-step" data-step="-1" aria-label="Previous year">
						<span class="icon-left-16x16"></span>
					</button>
					<span class="btr-spending-year"></span>
					<button type="button" class="btr-spending-step" data-step="1" aria-label="Next year">
						<span class="icon-right-16x16"></span>
					</button>
				</div>
			</div>
		</div>
		<p class="btr-spending-note text-secondary" hidden></p>
		<div class="btr-spending-chart" role="list"></div>
		<div class="btr-spending-caption">
			<span class="btr-spending-caption-text"></span>
			<button type="button" class="btn-link btr-spending-clear" hidden>Show all time</button>
		</div>
		<div class="btr-spending-lists"></div>
	</div>`

/** One bar of the chart, a month or a year. */
const bar = (
	period: string,
	label: string,
	robux: number,
	count: number,
	max: number,
	selected: string | null,
) => {
	const item = html`<button
		type="button"
		class="btr-spending-bar"
		role="listitem"
		title="${formatPeriod(period)}: ${formatNumber(robux)} Robux, ${purchasesText(count)}"
	>
		<span class="btr-spending-bar-value">${robux ? compact.format(robux) : ""}</span>
		<span class="btr-spending-bar-track"><span class="btr-spending-bar-fill"></span></span>
		<span class="btr-spending-bar-label">${label}</span>
	</button>`

	item.dataset.period = period
	item.classList.toggle("btr-selected", selected === period)
	item.classList.toggle("btr-dimmed", !!selected && selected !== period)
	item.$req<HTMLElement>(".btr-spending-bar-fill").style.height = `${max ? (robux / max) * 100 : 0}%`
	return item
}

const renderChart = (root: HTMLElement, state: State) => {
	const lastYear = new Date().getFullYear()
	const firstYear = state.months.length ? Number(state.months[0].month.slice(0, 4)) : lastYear
	const chart = root.$req(".btr-spending-chart")

	for (const button of root.$findAll<HTMLElement>(".btr-spending-mode")) {
		button.setAttribute("aria-pressed", String(button.dataset.mode === state.mode))
	}

	const years = root.$req<HTMLElement>(".btr-spending-years")
	years.hidden = state.mode !== "month"
	root.$req(".btr-spending-year").textContent = String(state.year)
	root.$req<HTMLButtonElement>("[data-step='-1']").disabled = state.year <= firstYear
	root.$req<HTMLButtonElement>("[data-step='1']").disabled = state.year >= lastYear

	if (state.mode === "month") {
		const months = monthsOfYear(state.months, state.year)
		const max = Math.max(...months.map((entry) => entry.robux))
		chart.replaceChildren(
			...months.map((entry) =>
				bar(
					entry.month,
					formatPeriod(entry.month, true).split(" ")[0],
					entry.robux,
					entry.count,
					max,
					state.selected,
				),
			),
		)
	} else {
		const yearTotals = byYear(state.months, lastYear)
		const max = Math.max(0, ...yearTotals.map((entry) => entry.robux))
		chart.replaceChildren(
			...yearTotals.map((entry) =>
				bar(String(entry.year), String(entry.year), entry.robux, entry.count, max, state.selected),
			),
		)
	}

	chart.dataset.mode = state.mode
}

/** One list, By creator or By experience, as a table like the summary's. */
const listTable = (state: State, title: string, entries: GroupTotal[], isCreator: boolean) => {
	const table = html`<div class="btr-spending-list">
		<table class="table btr-spending-table">
			<tbody>
				<tr class="border-bottom">
					<th>${title}</th>
					<th class="amount">Amount</th>
				</tr>
			</tbody>
		</table>
		<button type="button" class="btn-control-sm btr-spend-more">Show more</button>
	</div>`

	const body = table.$req("tbody")
	const more = table.$req<HTMLButtonElement>(".btr-spend-more")
	let shown = 0

	if (!entries.length) {
		body.append(
			html`<tr>
				<td class="text-secondary" colspan="2">Nothing in this time</td>
			</tr>`,
		)
	}

	const showMore = () => {
		const images = new Map<number, HTMLImageElement>()
		const kind: ThumbnailKind = isCreator ? "User" : "Game"
		const groupImages = new Map<number, HTMLImageElement>()

		for (const entry of entries.slice(shown, shown + LIST_STEP)) {
			const row = html`<tr>
				<td class="btr-spending-name">
					<span class="btr-spending-icon"><img alt="" /></span>
					<span class="btr-spending-name-text">
						<span class="btr-spending-name-line"></span>
						<span class="btr-spending-count text-secondary">${purchasesText(entry.count)}</span>
					</span>
					<button type="button" class="btn-link summary-view-details btr-spending-view">
						View purchases
					</button>
				</td>
				<td class="amount icon-robux-container"></td>
			</tr>`

			const image = row.$req<HTMLImageElement>(".btr-spending-icon img")
			image.parentElement!.classList.toggle("btr-round", isCreator && entry.type === "User")
			;(isCreator && entry.type === "Group" ? groupImages : images).set(entry.id, image)

			row.$req(".btr-spending-name-line").append(
				nameLink(entry.name, groupLink(entry, isCreator), "btr-spending-link"),
			)
			row.$req(".amount").append(robuxAmount(entry.robux))
			row.$req(".btr-spending-view").$on("click", () => void openPurchases(state, entry, isCreator))
			body.append(row)
		}

		shown += LIST_STEP
		more.hidden = shown >= entries.length
		void loadThumbnails(kind, images)
		void loadThumbnails("Group", groupImages)
	}

	more.$on("click", showMore)
	showMore()
	return table
}

/**
 * Adds the breakdown under the summary table, until `signal` aborts. Roblox
 * draws the summary again when the filters change, and the breakdown keeps
 * what was picked across that.
 */
export const initSpendingBreakdown = (userId: number, signal: AbortSignal): void => {
	const state: State = {
		userId,
		mode: "month",
		year: new Date().getFullYear(),
		selected: null,
		months: [],
		status: null,
	}

	let root: HTMLElement | null = null
	// Answers to older questions are dropped, as picking months quickly asks many.
	let listsAsked = 0

	const renderCaption = (total: { robux: number; count: number }) => {
		if (!root) {
			return
		}

		const text = root.$req(".btr-spending-caption-text")
		text.replaceChildren(
			`${state.selected ? formatPeriod(state.selected) : "All time"}: ${purchasesText(total.count)}, `,
			robuxAmount(total.robux),
		)
		root.$req<HTMLElement>(".btr-spending-clear").hidden = !state.selected
	}

	const loadLists = async () => {
		const asked = ++listsAsked
		const range = state.selected ? periodRange(state.selected) : null
		const groups = await backgroundScript.ask("spendingGroups", {
			userId,
			from: range?.from,
			to: range?.to,
		})

		if (asked !== listsAsked || !root || !groups) {
			return
		}

		renderCaption(groups.total)
		root.$req(".btr-spending-lists").replaceChildren(
			listTable(state, "By creator", groups.creators, true),
			listTable(state, "By experience", groups.experiences, false),
		)
	}

	const renderNote = () => {
		const note = root?.$req<HTMLElement>(".btr-spending-note")

		if (!note || !state.status) {
			return
		}

		note.hidden = state.status.complete && !state.status.reachedLimit
		note.textContent = !state.status.complete
			? scanningText(state.status)
			: "Roblox only lets your history be read so far back, so the oldest purchases may be missing"
	}

	const load = async () => {
		const summary = await backgroundScript.ask("spendingSummary", userId)

		if (!summary || signal.aborted) {
			return
		}

		state.months = summary.months
		state.status = summary.status

		if (root) {
			renderNote()
			renderChart(root, state)
			await loadLists()
		}
	}

	const select = (period: string | null) => {
		state.selected = period === state.selected ? null : period

		if (root) {
			renderChart(root, state)
			void loadLists()
		}
	}

	const attach = (summaryTable: Element) => {
		const holder = summaryTable.parentElement

		if (!holder || holder.$find(":scope > .btr-spending")) {
			return
		}

		root = sectionMarkup()
		holder.append(root)

		root.$on("click", ".btr-spending-mode", (ev: Event) => {
			const mode = (ev.currentTarget as HTMLElement).dataset.mode as Mode
			if (mode !== state.mode) {
				state.mode = mode
				renderChart(root!, state)
			}
		})
		root.$on("click", ".btr-spending-step", (ev: Event) => {
			state.year += Number((ev.currentTarget as HTMLElement).dataset.step)
			renderChart(root!, state)
		})
		root.$on("click", ".btr-spending-bar", (ev: Event) => {
			select((ev.currentTarget as HTMLElement).dataset.period ?? null)
		})
		root.$on("click", ".btr-spending-clear", () => select(null))

		renderNote()
		renderChart(root, state)
		void loadLists()
	}

	watch("#transactions-web-app .summary table.summary", attach, { signal })
	void load()
	onScanChange(userId, () => void load(), signal)
}
