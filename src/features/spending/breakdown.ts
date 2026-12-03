import { holdRow } from "@/dom/holdSpace"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import { api, orNull } from "@/api"
import { thumbnails as thumbs, type ThumbType } from "@/api/cache"
import type { ThumbnailSize } from "@/api/endpoints/thumbnails"
import { delay, formatNumber, must } from "@/util"
import {
	byYear,
	itemTypeLabel,
	monthsOfYear,
	periodRange,
	type GroupTotal,
	type MonthTotal,
	type ScanStatus,
	type SpendRecord,
	type Total,
} from "@/features/spending/data"
import { kindLabel, type RevenueList } from "@/features/spending/earnData"
import type { SeriesColor } from "@/features/spending/insightsCharts"
import {
	earningsScanningText,
	formatDay,
	formatPeriod,
	onScanChange,
	openDialog,
	purchasesText,
	robuxAmount,
	salesText,
	scanningText,
} from "@/features/spending/ui"
import * as ui from "@/features/spending/ui"
import { on } from "@/dom/events"
import { req, findAll, find } from "@/dom/query"
import { button, iconButton } from "@/ui/button"
import { chip, setChipPressed } from "@/ui/chip"
import type { Icon } from "@/ui/types"

const LIST_STEP = 5
const PURCHASE_STEP = 50
const SIDE_KEY = "spendingSide"

type Mode = "month" | "year"
export type Side = "spending" | "revenue"
export type ListKind = "creator" | RevenueList
type Tab = Side | "insights"

interface State {
	userId: number
	side: Side
	/** The Insights tab is showing rather than the side's. */
	insights: boolean
	mode: Mode
	year: number
	/** The month ("2025-03") or year ("2025") the lists are showing, or null for all time. */
	selected: string | null
	months: MonthTotal[]
	status: ScanStatus | null
}

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 })

const THUMBNAILS = {
	User: ["AvatarHeadShot", "48x48"],
	Group: ["GroupIcon", "150x150"],
	Game: ["GameIcon", "50x50"],
	Asset: ["Asset", "150x150"],
	GamePass: ["GamePass", "150x150"],
	DeveloperProduct: null,
	Bundle: ["BundleThumbnail", "150x150"],
} as const satisfies Record<string, [ThumbType, ThumbnailSize] | null>

// The batch endpoint has no kind for developer products, so theirs are asked by id and kept here.
const productIcons = new Map<number, string>()

type ThumbnailKind = keyof typeof THUMBNAILS

const isThumbnailKind = (kind: string): kind is ThumbnailKind => Object.hasOwn(THUMBNAILS, kind)

// Roblox answers Pending for a thumbnail it is still making, so those are retried.
const THUMBNAIL_TRIES = 3
const THUMBNAIL_RETRY = 1500

const loadThumbnails = async (kind: ThumbnailKind, images: Map<number, HTMLImageElement>) => {
	const show = (urls: ReadonlyMap<number, string>) => {
		for (const [id, image] of images) {
			const url = urls.get(id)

			if (url && !image.src) {
				image.src = url
			}
		}
	}

	const known = THUMBNAILS[kind]

	if (known) {
		// The cache asks pending ones again itself.
		show(await thumbs.getMany(known[0], [...images.keys()], known[1], { placeholders: true }))
		return
	}

	show(productIcons)

	for (let attempt = 1; attempt <= THUMBNAIL_TRIES; attempt++) {
		const missing = [...images.keys()].filter((id) => !productIcons.has(id))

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

		const found = await orNull(
			api.thumbnails.of({
				kind: "developer-products/icons",
				ids: missing,
				size: "150x150",
				isCircular: false,
			}),
		)

		for (const item of found ?? []) {
			if (item.imageUrl) {
				productIcons.set(item.targetId, item.imageUrl)
			}
		}

		show(productIcons)
	}
}

const ITEM_PAGES: Record<string, string> = {
	GamePass: "game-pass",
	Asset: "catalog",
	Bundle: "bundles",
}

const itemPage = (type: string | undefined, id: number | undefined, placeId?: number) => {
	const page = type && ITEM_PAGES[type]
	return page && id
		? `https://www.roblox.com/${page}/${id}`
		: placeId
			? `https://www.roblox.com/games/${placeId}`
			: null
}

const profileLink = (type: "User" | "Group" | undefined, id: number) =>
	type === "Group"
		? `https://www.roblox.com/communities/${id}`
		: `https://www.roblox.com/users/${id}/profile`

const entryLink = (entry: GroupTotal, list: ListKind) =>
	list === "creator" || list === "buyer" || list === "community"
		? profileLink(entry.type, entry.id)
		: list === "item"
			? itemPage(entry.itemType, entry.id, entry.placeId)
			: entry.placeId
				? `https://www.roblox.com/games/${entry.placeId}`
				: null

/** Which thumbnail an entry shows, or null for none. */
const thumbnailOf = (entry: GroupTotal, list: ListKind): ThumbnailKind | null =>
	list === "creator" || list === "buyer" || list === "community"
		? entry.type === "Group"
			? "Group"
			: "User"
		: list === "item"
			? entry.itemType && isThumbnailKind(entry.itemType)
				? entry.itemType
				: null
			: "Game"

/** Holders whose image never got a picture show a placeholder instead. */
const markMissing = (images: Iterable<HTMLImageElement>) => {
	for (const image of images) {
		image.parentElement?.classList.toggle("btr-no-icon", !image.src)
	}
}

/** Loads each entry's thumbnail into its image, which sits in its round or square holder. */
const showIcons = (list: ListKind, images: ReadonlyArray<readonly [GroupTotal, HTMLImageElement]>) => {
	const byKind = new Map<ThumbnailKind, Map<number, HTMLImageElement>>()
	const without: HTMLImageElement[] = []

	for (const [entry, image] of images) {
		const kind = thumbnailOf(entry, list)
		must(image.parentElement, "image holder").classList.toggle("btr-round", kind === "User")

		if (kind) {
			const forKind = byKind.get(kind) ?? new Map<number, HTMLImageElement>()
			forKind.set(entry.id, image)
			byKind.set(kind, forKind)
		} else {
			without.push(image)
		}
	}

	markMissing(without)

	for (const [kind, forKind] of byKind) {
		void loadThumbnails(kind, forKind).finally(() => markMissing(forKind.values()))
	}
}

const nameLink = (name: string, url: string | null, className: string) =>
	url
		? html`<a class="${className} text-link" href="${url}">${name}</a>`
		: html`<span class="${className}">${name}</span>`

const countText = (side: Side, count: number, list?: ListKind) =>
	list === "community"
		? ui.payoutsText(count)
		: side === "revenue"
			? salesText(count)
			: purchasesText(count)

const readError = (side: Side) => `Couldn't read your ${side === "revenue" ? "sales" : "purchases"}`

const loadRecords = (state: State, entry: GroupTotal, list: ListKind, from?: number, to?: number) =>
	list === "creator" || state.side === "spending"
		? backgroundScript.ask("spendingPurchases", {
				userId: state.userId,
				creator: list === "creator" ? entry.key : undefined,
				universeId: list === "creator" ? undefined : entry.id,
				from,
				to,
			})
		: backgroundScript.ask("earningsRecords", { userId: state.userId, list, key: entry.key, from, to })

// A sale of one item is named by its buyer, as the dialog's title already names the item.
const namedByBuyer = (state: State, list: ListKind) => state.side === "revenue" && list === "item"

const recordName = (record: SpendRecord, state: State, list: ListKind) => {
	if (namedByBuyer(state, list)) {
		const { creatorId, creatorType, creatorName } = record
		return nameLink(
			creatorName ?? "Unknown buyer",
			creatorId && creatorType ? profileLink(creatorType, creatorId) : null,
			"btr-spend-purchase-link",
		)
	}

	return nameLink(
		record.itemName ?? kindLabel(record.kind) ?? "Unknown item",
		itemPage(record.itemType, record.itemId),
		"btr-spend-purchase-link",
	)
}

const recordDetail = (record: SpendRecord, state: State, list: ListKind) => {
	const type = record.itemType ? itemTypeLabel(record.itemType) : ""
	const parts =
		state.side === "spending"
			? [type, list === "creator" ? record.gameName : record.creatorName]
			: list === "item" || list === "community"
				? [record.gameName]
				: [type, list === "buyer" ? record.gameName : record.creatorName]

	return [...parts, formatDay(record.at)].filter(Boolean).join(" · ")
}

const openRecords = async (state: State, entry: GroupTotal, list: ListKind) => {
	const range = state.selected ? periodRange(state.selected) : null
	const dialog = openDialog(entry.name)
	dialog.body.append(ui.statusLine(ui.LOADING))

	const records = await loadRecords(state, entry, list, range?.from, range?.to)

	if (!records) {
		dialog.body.replaceChildren(ui.statusLine(readError(state.side), true))
		return
	}

	const listElement = html`<ul class="btr-spend-purchases"></ul>`
	const more = button({ label: "Show more", size: "small", className: "btr-spend-more" })
	let shown = 0

	const showMore = () => {
		for (const record of records.slice(shown, shown + PURCHASE_STEP)) {
			const item = html`<li class="btr-spend-purchase">
				<span class="btr-spend-purchase-text">
					<span class="btr-spend-purchase-name text-body-medium"></span>
					<span class="text-body-small content-muted">${recordDetail(record, state, list)}</span>
				</span>
			</li>`
			req(item, ".btr-spend-purchase-name").append(recordName(record, state, list))
			item.append(robuxAmount(record.robux))
			listElement.append(item)
		}

		shown += PURCHASE_STEP
		more.hidden = shown >= records.length
	}

	on(more, "click", showMore)
	showMore()

	const total = records.reduce((sum, record) => sum + record.robux, 0)
	const summary = html`<p class="btr-spend-purchases-total text-body-medium margin-none">
		${countText(state.side, records.length, list)}${state.selected ? ` in ${formatPeriod(state.selected)}` : ""}
		·
	</p>`
	summary.append(robuxAmount(total))

	dialog.body.replaceChildren(summary, listElement, more)
}

const sectionMarkup = (sides: readonly Tab[]) => {
	const root = html`<div class="btr-spending">
		<div class="btr-spending-head">
			<div class="btr-spending-controls">
				<div class="btr-spending-modes flex gap-small" role="group" aria-label="Group by"></div>
				<div class="btr-spending-years gap-xsmall">
					<span class="btr-spending-year text-title-medium content-emphasis"></span>
				</div>
			</div>
			<div class="btr-spending-insights-controls"></div>
		</div>
		<p class="btr-spending-note content-muted" hidden></p>
		<div class="btr-spending-chart" role="list"></div>
		<div class="btr-spending-caption">
			<span class="btr-spending-caption-text"></span>
			<button type="button" class="btn-link btr-spending-clear" hidden>Show all time</button>
		</div>
		<div class="btr-spending-lists"></div>
		<div class="btr-spending-insights"></div>
	</div>`

	req(root, ".btr-spending-modes").append(
		...(["month", "year"] as const).map((mode) => {
			const element = chip({
				label: mode === "month" ? "Months" : "Years",
				className: "btr-spending-mode",
			})
			element.dataset["mode"] = mode
			return element
		}),
	)

	const year = req(root, ".btr-spending-year")
	const step = (by: number, label: string, icon: Icon) => {
		const element = iconButton({ icon, label, size: "small", className: "btr-spending-step" })
		element.dataset["step"] = String(by)
		return element
	}

	year.before(step(-1, "Previous year", "regular-chevron-large-left"))
	year.after(step(1, "Next year", "regular-chevron-large-right"))

	const head = req(root, ".btr-spending-head")
	const titles: Record<Tab, string> = { spending: "Spending", revenue: "Revenue", insights: "Insights" }

	if (sides.length > 1) {
		// Roblox's own tabs, as on a game's page.
		const tabs = html`<div class="rbx-tabs-horizontal btr-spending-tabs">
			<ul class="nav nav-tabs" role="tablist"></ul>
		</div>`
		req(tabs, "ul").append(
			...sides.map((side) => {
				const tab = html`<li class="rbx-tab" role="presentation">
					<a class="rbx-tab-heading btr-spending-tab" role="tab" href="#">
						<span class="text-lead">${titles[side]}</span>
					</a>
				</li>`
				req<HTMLElement>(tab, "a").dataset["side"] = side
				return tab
			}),
		)
		head.before(tabs)
	} else {
		head.prepend(html`<h2 class="btr-spending-title">${titles[must(sides[0], "side")]}</h2>`)
	}

	return root
}

const bar = (
	state: State,
	period: string,
	label: string,
	total: Total,
	max: number,
	selected: string | null,
) => {
	const count = state.side === "spending" ? `, ${purchasesText(total.count)}` : ""
	const item = html`<button
		type="button"
		class="btr-spending-bar"
		role="listitem"
		title="${formatPeriod(period)}: ${formatNumber(total.robux)} Robux${count}"
	>
		<span class="btr-spending-bar-value">${total.robux ? compact.format(total.robux) : ""}</span>
		<span class="btr-spending-bar-track"><span class="btr-spending-bar-fill"></span></span>
		<span class="btr-spending-bar-label">${label}</span>
	</button>`

	item.dataset["period"] = period
	item.classList.toggle("btr-selected", selected === period)
	item.classList.toggle("btr-dimmed", !!selected && selected !== period)
	req<HTMLElement>(item, ".btr-spending-bar-fill").style.height = `${max ? (total.robux / max) * 100 : 0}%`
	return item
}

const renderChart = (root: HTMLElement, state: State) => {
	const lastYear = new Date().getFullYear()
	const firstMonth = state.months[0]
	const firstYear = firstMonth ? Number(firstMonth.month.slice(0, 4)) : lastYear
	const chart = req(root, ".btr-spending-chart")

	for (const button of findAll<HTMLButtonElement>(root, ".btr-spending-mode")) {
		setChipPressed(button, button.dataset["mode"] === state.mode)
	}

	for (const tab of findAll<HTMLElement>(root, ".btr-spending-tab")) {
		const selected = tab.dataset["side"] === (state.insights ? "insights" : state.side)
		tab.setAttribute("aria-selected", String(selected))
		tab.tabIndex = selected ? 0 : -1
		tab.parentElement?.classList.toggle("active", selected)
	}

	const years = req<HTMLElement>(root, ".btr-spending-years")
	years.hidden = state.mode !== "month"
	req(root, ".btr-spending-year").textContent = String(state.year)
	req<HTMLButtonElement>(root, "[data-step='-1']").disabled = state.year <= firstYear
	req<HTMLButtonElement>(root, "[data-step='1']").disabled = state.year >= lastYear

	const bars =
		state.mode === "month"
			? monthsOfYear(state.months, state.year).map((entry) => ({
					period: entry.month,
					label: formatPeriod(entry.month, true).split(" ")[0] ?? "",
					total: entry,
				}))
			: byYear(state.months, lastYear).map((entry) => ({
					period: String(entry.year),
					label: String(entry.year),
					total: entry,
				}))
	const max = Math.max(0, ...bars.map((entry) => entry.total.robux))
	const empty = max === 0

	chart.replaceChildren(
		...(empty
			? [ui.statusLine(ui.EMPTY)]
			: bars.map((entry) => bar(state, entry.period, entry.label, entry.total, max, state.selected))),
	)
	chart.toggleAttribute("data-empty", empty)

	if (empty) {
		chart.removeAttribute("role")
	} else {
		chart.setAttribute("role", "list")
	}

	chart.dataset["mode"] = state.mode
	chart.dataset["color"] = (state.side === "revenue" ? "second" : "first") satisfies SeriesColor
}

const listTable = (state: State, title: string, entries: GroupTotal[], list: ListKind) => {
	const view =
		list === "community" ? "View payouts" : state.side === "revenue" ? "View sales" : "View purchases"
	const table = html`<div class="btr-spending-list">
		<table class="table btr-spending-table">
			<tbody>
				<tr class="border-bottom">
					<th>${title}</th>
					<th class="amount">Amount</th>
				</tr>
			</tbody>
		</table>
	</div>`

	const body = req(table, "tbody")
	const more = button({ label: "Show more", size: "small", className: "btr-spend-more" })
	table.append(more)
	let shown = 0

	if (!entries.length) {
		body.append(
			html`<tr>
				<td class="content-muted" colspan="2">${ui.EMPTY}</td>
			</tr>`,
		)
	}

	const showMore = () => {
		const images: [GroupTotal, HTMLImageElement][] = []

		for (const entry of entries.slice(shown, shown + LIST_STEP)) {
			const row = html`<tr class="btr-spending-row">
				<td class="btr-spending-name">
					<span class="btr-spending-icon"><img alt="" /></span>
					<span class="btr-spending-name-text">
						<span class="btr-spending-name-line"></span>
						<span class="btr-spending-count content-muted"
							>${countText(state.side, entry.count, list)}</span
						>
					</span>
					<button type="button" class="btn-link summary-view-details btr-spending-view">
						${view}
					</button>
				</td>
				<td class="amount icon-robux-container"></td>
			</tr>`

			images.push([entry, req<HTMLImageElement>(row, ".btr-spending-icon img")])
			req(row, ".btr-spending-name-line").append(
				nameLink(entry.name, entryLink(entry, list), "btr-spending-link"),
			)
			req(row, ".amount").append(robuxAmount(entry.robux))
			// The name links to its page; the rest of the row opens the purchases.
			on(row, "click", (ev: MouseEvent) => {
				if (!(ev.target as Element).closest("a")) {
					void openRecords(state, entry, list)
				}
			})
			body.append(row)
		}

		shown += LIST_STEP
		more.hidden = shown >= entries.length

		showIcons(list, images)
	}

	on(more, "click", showMore)
	showMore()
	return table
}

const captionText = (state: State, total: Total, sales: number) => {
	const period = state.selected ? formatPeriod(state.selected) : "All time"

	if (state.side === "spending") {
		return `${period}: ${purchasesText(total.count)} · `
	}

	const payouts = total.count - sales
	const parts = [
		sales || !payouts ? salesText(sales) : "",
		payouts === 1 ? "1 payout" : payouts ? `${formatNumber(payouts)} payouts` : "",
	]
	return `${period}: ${parts.filter(Boolean).join(", ")} · `
}

interface Lists {
	total: Total
	sales: number
	tables: [string, GroupTotal[], ListKind][]
}

const loadListData = async (state: State, from?: number, to?: number): Promise<Lists | null> => {
	if (state.side === "spending") {
		const groups = await backgroundScript.ask("spendingGroups", { userId: state.userId, from, to })
		return groups
			? {
					total: groups.total,
					sales: 0,
					tables: [
						["By creator", groups.creators, "creator"],
						["By experience", groups.experiences, "experience"],
					],
				}
			: null
	}

	const groups = await backgroundScript.ask("earningsGroups", { userId: state.userId, from, to })
	return groups
		? {
				total: groups.total,
				sales: groups.sales,
				tables: [
					["By item", groups.items, "item"],
					["By experience", groups.experiences, "experience"],
					["By buyer", groups.buyers, "buyer"],
					...(groups.communities
						? [
								[
									"By community",
									groups.communities,
									"community",
								] satisfies Lists["tables"][number],
							]
						: []),
				],
			}
		: null
}

/** Roblox redraws the summary when filters change; the breakdown keeps what was picked. */
export const initSpendingBreakdown = (
	userId: number,
	sides: readonly Side[],
	insights: boolean,
	signal: AbortSignal,
): void => {
	const remembered = btrLocalStorage.getItem<Tab>(SIDE_KEY)
	const tabs: Tab[] = [...sides, ...(insights ? (["insights"] as const) : [])]
	const opened = remembered && tabs.includes(remembered) ? remembered : must(tabs[0], "tab")
	const state: State = {
		userId,
		side: opened !== "insights" ? opened : (sides[0] ?? "spending"),
		insights: opened === "insights",
		mode: "month",
		year: new Date().getFullYear(),
		selected: null,
		months: [],
		status: null,
	}

	let root: HTMLElement | null = null
	// Answers to older questions are dropped, as picking months quickly asks many.
	let listsAsked = 0
	let summaryAsked = 0
	let drawn = ""

	/** A loading or error line in place of the lists. */
	const showLine = (text: string, alert = false) => {
		if (root) {
			req(root, ".btr-spending-caption-text").replaceChildren()
			req(root, ".btr-spending-lists").replaceChildren(ui.statusLine(text, alert))
		}
	}

	const loadLists = async () => {
		const asked = ++listsAsked
		const range = state.selected ? periodRange(state.selected) : null
		const lists = await loadListData(state, range?.from, range?.to)

		if (asked !== listsAsked || !root) {
			return
		}

		if (!lists) {
			showLine(readError(state.side), true)
			return
		}

		const text = req(root, ".btr-spending-caption-text")
		text.replaceChildren(captionText(state, lists.total, lists.sales), robuxAmount(lists.total.robux))
		req<HTMLElement>(root, ".btr-spending-clear").hidden = !state.selected

		const holder = req<HTMLElement>(root, ".btr-spending-lists")
		holder.dataset["count"] = String(lists.tables.length)
		holder.replaceChildren(
			...lists.tables.map(([title, entries, list]) => listTable(state, title, entries, list)),
		)
	}

	const renderNote = () => {
		const note = root && req(root, ".btr-spending-note")
		const status = state.status

		if (!note || !status) {
			return
		}

		const revenue = state.side === "revenue"
		const complete = revenue ? status.earningsComplete : status.complete
		const reachedLimit = revenue ? status.earningsReachedLimit : status.reachedLimit

		note.hidden = complete && !reachedLimit
		note.textContent = !complete
			? revenue
				? earningsScanningText(status)
				: scanningText(status)
			: `${ui.CUT_OFF}, so it isn't counted`
	}

	const load = async () => {
		const asked = ++summaryAsked
		const summary =
			state.side === "revenue"
				? await backgroundScript.ask("earningsSummary", userId)
				: await backgroundScript.ask("spendingSummary", userId)

		if (signal.aborted || asked !== summaryAsked) {
			return
		}

		if (!summary) {
			drawn = ""
			showLine(readError(state.side), true)
			return
		}

		// The scan announces each run, with a new time; an unchanged summary isn't drawn again.
		const json = JSON.stringify({ ...summary, status: { ...summary.status, at: 0, scanning: false } })

		if (json === drawn) {
			return
		}

		drawn = json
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

	// Its code loads the first time it's opened, and again for each new breakdown Roblox makes us draw.
	let insightsShown: AbortController | null = null

	const showInsights = () => {
		if (!root) {
			return
		}

		root.classList.toggle("btr-show-insights", state.insights)

		if (!state.insights || insightsShown) {
			return
		}

		const shown = new AbortController()
		const section = root
		insightsShown = shown
		signal.addEventListener("abort", () => shown.abort(), { once: true })

		void import("@/features/spending/insightsView").then((view) => {
			if (!shown.signal.aborted) {
				view.showInsights({
					userId,
					signal: shown.signal,
					ui,
					controls: req(section, ".btr-spending-insights-controls"),
					holder: req(section, ".btr-spending-insights"),
					showIcons,
					linkOf: entryLink,
				})
			}
		})
	}

	const switchTo = (tab: Tab) => {
		if (!root) {
			return
		}

		btrLocalStorage.setItem(SIDE_KEY, tab)
		state.insights = tab === "insights"
		showInsights()

		if (tab === "insights" || tab === state.side) {
			renderChart(root, state)
			return
		}

		state.side = tab
		state.selected = null
		state.months = []
		// The other side's lists, still on their way, aren't drawn under this one.
		listsAsked++
		drawn = ""
		renderChart(root, state)
		showLine(ui.LOADING)
		void load()
	}

	const attach = (summaryTable: Element) => {
		const holder = summaryTable.parentElement

		if (!holder || find(holder, ":scope > .btr-spending")) {
			return
		}

		root = sectionMarkup(tabs)

		if (summaryTable instanceof HTMLElement) {
			holdRow(holder, summaryTable, "transactionsSummary", signal)
		}

		holder.append(root)
		insightsShown?.abort()
		insightsShown = null

		on(root, "click", ".btr-spending-tab", (ev) => {
			ev.preventDefault()
			switchTo(ev.currentTarget.dataset["side"] as Tab)
		})
		// The arrow keys move between tabs, as in any tab list.
		on(root, "keydown", ".btr-spending-tab", (ev) => {
			const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0

			if (step) {
				ev.preventDefault()
				const all = findAll<HTMLElement>(must(root, "breakdown"), ".btr-spending-tab")
				const next = all[(all.indexOf(ev.currentTarget) + step + all.length) % all.length]!
				next.focus()
				switchTo(next.dataset["side"] as Tab)
			}
		})
		on(root, "click", ".btr-spending-mode", (ev: Event) => {
			const mode = (ev.currentTarget as HTMLElement).dataset["mode"] as Mode
			if (mode !== state.mode) {
				state.mode = mode
				renderChart(must(root, "breakdown"), state)
			}
		})
		on(root, "click", ".btr-spending-step", (ev: Event) => {
			state.year += Number((ev.currentTarget as HTMLElement).dataset["step"])
			renderChart(must(root, "breakdown"), state)
		})
		on(root, "click", ".btr-spending-bar", (ev: Event) => {
			select((ev.currentTarget as HTMLElement).dataset["period"] ?? null)
		})
		on(root, "click", ".btr-spending-clear", () => select(null))

		renderNote()
		renderChart(root, state)
		showInsights()

		if (sides.length) {
			showLine(ui.LOADING)
			void loadLists()
		}
	}

	watch("#transactions-web-app .summary table.summary", attach, { signal })

	if (sides.length) {
		void load()
		onScanChange(userId, () => void load(), signal)
	}
}
