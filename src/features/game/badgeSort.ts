import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { isId, isRecord, listOf, readPage } from "@/api/check"
import { formatNumber, formatUrlName, getJson } from "@/util"
import {
	BADGE_SORTS,
	isBadgeSort,
	needsOwnership,
	parseBadges,
	sortBadges,
	sortDate,
	type BadgeSort,
	type GameBadge,
} from "@/features/game/badgeSorts"
import { getIcons } from "@/features/privateGames/data"
import { badgeRarity } from "@/features/privateGames/status"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { SETTINGS } from "@/platform/settings"
import { cursorParam, inBatches } from "@/api/helpers"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { dateFormat } from "@/util/date"
import { req } from "@/dom/query"

const SORT_SETTING = "gamedetails.badgeSortBy"
const GRID_SETTING = "gamedetails.badgeGrid"

// Roblox's list starts with three; a grid has room for a few rows of them.
const FIRST_SHOWN = { list: 3, grid: 12 }
const SHOW_MORE = { list: 15, grid: 24 }

// Past this many pages a game's badges are cut short rather than asked for forever.
const MAX_PAGES = 20

const AWARDED_BATCH = 100

// Roblox has usually asked for the first page already, by the time its list shows.
const REUSE_WAIT = 1500

const badgeLists = new Map<number, Promise<GameBadge[] | null>>()
const ownedLists = new Map<string, Promise<Set<number> | null>>()
const icons = new Map<number, string>()

const anyItem = (item: unknown) => item

const badgesUrl = (universeId: number) => `https://badges.roblox.com/v1/universes/${universeId}/badges?`

const fetchBadges = async (universeId: number): Promise<GameBadge[] | null> => {
	let base = badgesUrl(universeId)
	let robloxUrl = ""
	const reused = await waitForRobloxResponse((url, json) => {
		const match = url.startsWith(base) && !url.includes("cursor=") && readPage(json, anyItem) !== null
		robloxUrl = match ? url : robloxUrl
		return match
	}, REUSE_WAIT)

	// The later pages in the same language Roblox asked for the first in.
	const language = new URL(robloxUrl || base).searchParams.get("languageCode")
	if (language) {
		base += `languageCode=${encodeURIComponent(language)}&`
	}

	const first = readPage(reused ?? (await getJson(`${base}limit=100&sortOrder=Asc`)), anyItem)

	if (!first) {
		return null
	}

	const all = [...first.items]
	let cursor = first.next

	for (let page = 1; cursor && page < MAX_PAGES; page++) {
		const json = readPage(await getJson(`${base}limit=100&sortOrder=Asc${cursorParam(cursor)}`), anyItem)

		if (!json) {
			return null
		}

		all.push(...json.items)
		cursor = json.next
	}

	return parseBadges(all)
}

const getBadges = (universeId: number) => {
	let found = badgeLists.get(universeId)

	if (!found) {
		found = fetchBadges(universeId)
		badgeLists.set(universeId, found)
		// A failure is asked again next time rather than kept.
		void found.then((badges) => badges ?? badgeLists.delete(universeId))
	}

	return found
}

const fetchOwned = async (userId: number, badgeIds: number[]): Promise<Set<number> | null> => {
	let failed = false

	const awarded = await inBatches(badgeIds, AWARDED_BATCH, async (batch) => {
		const json = await getJson(
			`https://badges.roblox.com/v1/users/${userId}/badges/awarded-dates?badgeIds=${batch.join(",")}`,
		)
		const entries = listOf(json, "data", anyItem)
		failed ||= !entries
		return entries ?? []
	})

	return failed
		? null
		: new Set(awarded.map((entry) => (isRecord(entry) ? entry["badgeId"] : null)).filter(isId))
}

const getOwned = async (universeId: number, badges: GameBadge[]) => {
	const userId = await loggedInUserPromise

	if (userId <= 0) {
		return new Set<number>()
	}

	const key = `${userId}:${universeId}`
	let found = ownedLists.get(key)

	if (!found) {
		found = fetchOwned(
			userId,
			badges.map((badge) => badge.id),
		)
		ownedLists.set(key, found)
		void found.then((owned) => owned ?? ownedLists.delete(key))
	}

	return found
}

const loadIcons = async (badgeIds: number[]) => {
	const missing = badgeIds.filter((id) => !icons.has(id))

	if (missing.length) {
		for (const [id, url] of await getIcons("BadgeIcon", missing)) {
			icons.set(id, url)
		}
	}
}

/** The same markup as Roblox's own rows, so the page's badge tweaks apply to these too. */
const badgeRow = (badge: GameBadge, dateOf: "created" | "updated" | null) => {
	const row = html`<li class="stack-row badge-row btr-sorted-badge">
		<div class="badge-image">
			<a href="https://www.roblox.com/badges/${badge.id}/${formatUrlName(badge.name)}"
				><span class="thumbnail-2d-container badge-image-container"></span
			></a>
		</div>
		<div class="badge-content">
			<div class="badge-data-container">
				<div class="font-header-2 badge-name">${badge.name}</div>
				<p class="para-overflow">${badge.description}</p>
			</div>
			<ul class="badge-stats-container">
				<li>
					<div class="text-label">Rarity</div>
					<div class="font-header-2 badge-stats-info">${badgeRarity(badge.winRate * 100)}</div>
				</li>
				<li>
					<div class="text-label">Won Yesterday</div>
					<div class="font-header-2 badge-stats-info">${formatNumber(badge.wonYesterday)}</div>
				</li>
				<li>
					<div class="text-label">Won Ever</div>
					<div class="font-header-2 badge-stats-info">${formatNumber(badge.wonEver)}</div>
				</li>
			</ul>
		</div>
	</li>`

	const icon = icons.get(badge.id)
	if (icon) {
		req(row, ".badge-image-container").append(html`<img src="${icon}" alt="" />`)
	}

	const date = dateOf && badge[dateOf]
	if (date) {
		req(row, ".badge-name").after(
			html`<div class="btr-badge-date text-label">
				${dateOf === "created" ? "Created" : "Updated"} ${dateFormat(new Date(date), "MMM D, YYYY")}
			</div>`,
		)
	}

	return row
}

const LIST_ICON = html`<svg viewBox="0 0 16 16" aria-hidden="true">
	<path d="M2 3.5h12M2 8h12M2 12.5h12"></path>
</svg>`

const GRID_ICON = html`<svg viewBox="0 0 16 16" aria-hidden="true">
	<rect x="2" y="2" width="5" height="5" rx="1"></rect>
	<rect x="9" y="2" width="5" height="5" rx="1"></rect>
	<rect x="2" y="9" width="5" height="5" rx="1"></rect>
	<rect x="9" y="9" width="5" height="5" rx="1"></rect>
</svg>`

const tools = () => {
	const node = html`<div class="btr-badge-tools">
		<div class="rbx-select-group select-group">
			<select class="input-field rbx-select select-option" aria-label="Sort badges"></select>
			<span class="icon-arrow icon-down-16x16"></span>
		</div>
		<div class="btr-badge-layout" role="radiogroup" aria-label="Badge layout">
			<button
				type="button"
				role="radio"
				class="btr-badge-layout-list"
				title="List"
				aria-label="List"
			></button>
			<button
				type="button"
				role="radio"
				class="btr-badge-layout-grid"
				title="Grid"
				aria-label="Grid"
			></button>
		</div>
	</div>`

	const select = req<HTMLSelectElement>(node, "select")
	for (const [value, label] of Object.entries(BADGE_SORTS)) {
		select.append(html`<option value="${value}">${label}</option>`)
	}

	req(node, ".btr-badge-layout-list").append(LIST_ICON.cloneNode(true))
	req(node, ".btr-badge-layout-grid").append(GRID_ICON.cloneNode(true))

	return node
}

const savedSort = (): BadgeSort => {
	const value = SETTINGS.get(SORT_SETTING)
	return isBadgeSort(value) ? value : "default"
}

const setup = (container: HTMLElement, universeId: number, signal: AbortSignal) => {
	if (container.querySelector(":scope .btr-badge-tools")) {
		return
	}

	const controls = tools()
	const select = req<HTMLSelectElement>(controls, "select")
	const list = html`<ul class="stack-list btr-badge-sorted-list"></ul>`
	const more = html<HTMLButtonElement>`<button
		type="button"
		class="btn-control-md btn-full-width btr-badge-sorted-more"
		hidden
	>
		See More
	</button>`
	const status = html`<p class="section-content-off btr-badge-sorted-status" hidden></p>`

	let sort = savedSort()
	let sorted: GameBadge[] = []
	let shown = 0
	let renderId = 0

	const layout = () => (container.classList.contains("btr-badges-grid") ? "grid" : "list")

	const setGrid = (grid: boolean) => {
		container.classList.toggle("btr-badges-grid", grid)
		req(controls, ".btr-badge-layout-list").setAttribute("aria-checked", String(!grid))
		req(controls, ".btr-badge-layout-grid").setAttribute("aria-checked", String(grid))
	}

	const showPage = async (id: number, count: number) => {
		const page = sorted.slice(shown, shown + count)
		shown += page.length

		await loadIcons(page.map((badge) => badge.id))
		if (id !== renderId || signal.aborted) {
			return
		}

		const dateOf = sortDate(sort)
		for (const badge of page) {
			list.append(badgeRow(badge, dateOf))
		}

		more.hidden = shown >= sorted.length
	}

	// One page at a time, so pages asked for together still land in order.
	let pages = Promise.resolve()
	const showMore = (count: number) => {
		const id = renderId
		pages = pages.then(() => (id === renderId ? showPage(id, count) : undefined))
		return pages
	}

	const showStatus = (message: string) => {
		status.textContent = message
		status.hidden = !message
	}

	const render = async () => {
		const id = ++renderId
		list.replaceChildren()
		more.hidden = true
		showStatus("")
		shown = 0
		sorted = []

		if (sort === "default") {
			container.classList.remove("btr-badges-sorted")
			return
		}

		container.classList.add("btr-badges-sorted")
		showStatus("Loading badges…")

		const badges = await getBadges(universeId)
		const owned = badges && needsOwnership(sort) ? await getOwned(universeId, badges) : new Set<number>()

		if (id !== renderId || signal.aborted) {
			return
		}

		if (!badges || !owned) {
			showStatus("Couldn't load the badges to sort them.")
			return
		}

		showStatus(badges.length ? "" : "This experience has no badges.")
		sorted = sortBadges(badges, sort, owned)
		await showMore(FIRST_SHOWN[layout()])
	}

	select.value = sort
	on(select, "change", () => {
		if (isBadgeSort(select.value)) {
			sort = select.value
			SETTINGS.set(SORT_SETTING, sort)
			void render()
		}
	})

	for (const grid of [false, true]) {
		on(req(controls, grid ? ".btr-badge-layout-grid" : ".btr-badge-layout-list"), "click", () => {
			setGrid(grid)
			SETTINGS.set(GRID_SETTING, grid)

			// A grid starts with more badges than a list does.
			if (sorted.length && shown < FIRST_SHOWN[layout()]) {
				void showMore(FIRST_SHOWN[layout()] - shown)
			}
		})
	}

	on(more, "click", () => void showMore(SHOW_MORE[layout()]))

	setGrid(!!SETTINGS.get(GRID_SETTING))
	container.append(status, list, more)

	watch(
		".container-header",
		(header) => {
			if (!header.contains(controls)) {
				header.append(controls)
			}
		},
		{ root: container, signal },
	)

	if (sort !== "default") {
		void render()
	}
}

export const initBadgeSort = (signal: AbortSignal): void => {
	watch(
		"#game-detail-meta-data",
		(meta) => {
			const universeId = Number((meta as HTMLElement).dataset["universeId"])

			if (isId(universeId)) {
				watch(
					".badge-container",
					(container) => setup(container as HTMLElement, universeId, signal),
					{
						signal,
					},
				)
			}
		},
		{ signal, once: true },
	)
}

export const badgeSortFeature = defineFeature({
	id: "badgeSort",
	settings: ["gamedetails.enabled", "gamedetails.badgeSort"],
	pages: "gamedetails",
	live: false,
	run: (ctx) => initBadgeSort(ctx.signal),
})
