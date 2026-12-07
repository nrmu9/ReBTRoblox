import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { isId } from "@/api/check"
import {
	BADGE_SORTS,
	isBadgeSort,
	needsOwnership,
	sortBadges,
	sortDate,
	type BadgeSort,
	type GameBadge,
} from "@/features/game/badgeSorts"
import { getIcons } from "@/features/privateGames/data"
import { badgeRow, getBadges } from "@/features/game/badgeList"
import { SETTINGS } from "@/platform/settings"
import { awarded } from "@/api/cache/awarded"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

const SORT_SETTING = "gamedetails.badgeSortBy"
const GRID_SETTING = "gamedetails.badgeGrid"

// Roblox's list starts with three; a grid has room for a few rows of them.
const FIRST_SHOWN = { list: 3, grid: 12 }
const SHOW_MORE = { list: 15, grid: 24 }

const ownedLists = new Map<string, Promise<Set<number> | null>>()
const icons = new Map<number, string>()

// Shares its answers with the owned marks on Roblox's own rows, which then ask nothing more.
const fetchOwned = async (userId: number, badgeIds: number[]): Promise<Set<number> | null> => {
	const dates = await awarded.getMany(userId, badgeIds)

	if (dates.size < new Set(badgeIds).size) {
		return null
	}

	return new Set([...dates].filter(([, date]) => date !== false).map(([id]) => id))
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

	let sort = savedSort()
	const controls = tools()
	const list = html`<ul class="stack-list btr-badge-sorted-list"></ul>`
	const more = html<HTMLButtonElement>`<button
		type="button"
		class="btn-control-md btn-full-width btr-badge-sorted-more"
		hidden
	>
		See More
	</button>`
	const status = html`<p class="section-content-off btr-badge-sorted-status" hidden></p>`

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
			const row = badgeRow(badge, icons.get(badge.id), dateOf)
			row.classList.add("btr-sorted-badge")
			list.append(row)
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

	void import("@/ui/dropdown").then(({ dropdown }) => {
		const { element, select } = dropdown({
			label: "Sort badges",
			size: "small",
			className: "btr-badge-sort",
			choices: Object.entries(BADGE_SORTS).map(([value, label]) => ({ value, label })),
			value: sort,
		})

		on(select, "change", () => {
			if (isBadgeSort(select.value)) {
				sort = select.value
				SETTINGS.set(SORT_SETTING, sort)
				void render()
			}
		})

		controls.prepend(element)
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
