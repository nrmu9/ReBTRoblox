import { defineFeature } from "@/runtime/define"
import { gameUniverseId } from "@/features/game/dom"
import { dateSince, dateFormat } from "@/util/date"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { api, orNull, pages } from "@/api"
import { formatNumber, formatUrlName } from "@/util"
import { clockFormat } from "@/util/clock"
import { loadIcons } from "@/features/game/icons"
import {
	matchesSearch,
	parsePlaces,
	PLACE_SORTS,
	sortPlaces,
	type PlaceSort,
	type UniversePlace,
} from "@/features/game/listSort"
import { getPlaceVersions } from "@/features/game/placeVersion"
import { on } from "@/dom/events"
import { find, req } from "@/dom/query"
import { onSearch, storeSearch } from "@/features/game/storeSales"
import { upgradeSelect } from "@/ui/upgradeSelect"

// The first page is asked for with the page, to know if there is more than one place.

/** Cards shown at first and added by each See More: two rows of six. */
const PAGE_SIZE = 12

const PANE_ID = "btr-subplaces"

/** Where Roblox's tabs keep the open one in the address, so a reload opens it again. */
const TAB_HASH = `#!/${PANE_ID}`

/** Roblox gives up to 100 places a page. */
const placeCard = (place: UniversePlace) => {
	const card = html`<div class="grid-item-container game-card-container btr-place-card">
		<a class="game-card-link" href="/games/${place.id}/${formatUrlName(place.name)}">
			<div class="game-card-thumb-container">
				<span class="thumbnail-2d-container game-tile-thumb"
					><img class="size-full" alt="${place.name}"
				/></span>
			</div>
			<div class="game-card-name game-name-title" title="${place.name}">${place.name}</div>
			<div class="game-card-info btr-place-info">
				<span class="info-label btr-place-version"></span>
			</div>
			<div class="game-card-info">
				<span
					class="info-label"
					title="${dateFormat(new Date(place.updated), `MMM D, YYYY, ${clockFormat()}`)}"
					>Updated ${dateSince(place.updated)}</span
				>
			</div>
		</a>
	</div>`

	if (place.isRoot) {
		req(card, ".btr-place-info").append(html`<span class="info-label">Start Place</span>`)
	}

	return card
}

const fillPane = (pane: HTMLElement, places: UniversePlace[], withSort: boolean) => {
	const content = html`<div class="btr-subplaces-content">
		<div class="container-header btr-store-header">
			<h2>Subplaces <span class="btr-store-count text-label">${formatNumber(places.length)}</span></h2>
			<div class="btr-store-controls"></div>
		</div>
		<div class="btr-place-cards"></div>
		<p class="section-content-off btr-store-empty" hidden>No places match your search.</p>
		<button type="button" class="btn-control-md btn-full-width btr-store-more" hidden>See More</button>
	</div>`

	const { element: searchBox, input: search } = storeSearch("Search places")
	const select = html<HTMLSelectElement>`<select aria-label="Sort places"></select>`
	req(content, ".btr-store-controls").append(searchBox)
	const list = req(content, ".btr-place-cards")
	const empty = req(content, ".btr-store-empty")
	const more = req<HTMLButtonElement>(content, ".btr-store-more")

	for (const [value, label] of Object.entries(PLACE_SORTS)) {
		select.append(html`<option value="${value}">${label}</option>`)
	}

	if (withSort) {
		req(content, ".btr-store-controls").append(select)
		void upgradeSelect(select, { label: "Sort places", size: "small", className: "btr-store-sort" })
	}

	// Kept as they're asked, so a search shown again while they're on their way doesn't ask twice.
	const versions = new Map<number, Promise<number | undefined>>()
	let matching: UniversePlace[] = []
	let shown = 0

	const showMore = () => {
		const page = matching.slice(shown, shown + PAGE_SIZE)
		const cards = new Map<number, HTMLElement>()

		for (const place of page) {
			const card = placeCard(place)
			list.append(card)
			cards.set(place.id, card)
		}

		shown += page.length
		more.hidden = shown >= matching.length

		void loadIcons("place", [...cards.keys()], (placeId, url) => {
			const card = cards.get(placeId)
			if (card) {
				find(card, "img")?.setAttribute("src", url)
			}
		})

		const unknown = page.filter((place) => !versions.has(place.id)).map((place) => place.id)

		if (unknown.length) {
			const asked = getPlaceVersions(unknown)

			for (const placeId of unknown) {
				versions.set(
					placeId,
					asked.then((found) => found.get(placeId)),
				)
			}
		}

		for (const [placeId, card] of cards) {
			void versions.get(placeId)?.then((version) => {
				if (version) {
					req(card, ".btr-place-version").textContent = `Version ${version}`
				}
			})
		}
	}

	const update = () => {
		matching = sortPlaces(
			places.filter((place) => matchesSearch(place.name, search.value)),
			select.value as PlaceSort,
		)
		shown = 0
		list.replaceChildren()
		empty.hidden = matching.length > 0
		showMore()
	}

	onSearch(search, update)
	on(select, "change", update)
	on(more, "click", showMore)
	update()

	pane.replaceChildren(content)
}

/** Roblox's own handler does the same once bound; any other tab closes this one through it. */
const openTab = (tab: HTMLElement, pane: HTMLElement) => {
	// Array.prototype, not for...of: Firefox content scripts can't iterate page DOM lists.
	for (const active of [tab, pane]) {
		Array.prototype.forEach.call(active.parentElement?.children ?? [], (other: Element) =>
			other.classList.toggle("active", other === active),
		)
	}

	// Kept in the address like Roblox's tabs, without a hashchange for it to answer.
	history.replaceState(history.state, "", TAB_HASH)
}

export const addSubplaces = async (universeId: number, withSort: boolean, signal: AbortSignal) => {
	const first = await orNull(api.develop.places({ universeId }))
	const firstPlaces = parsePlaces(first?.items)

	// A game of one place has nothing to list.
	if (signal.aborted || (firstPlaces.length < 2 && !first?.next)) {
		return
	}

	// Roblox's tab handler opens the pane its link points at.
	const tab = html`<li class="rbx-tab btr-tab" id="tab-btr-subplaces">
		<a class="rbx-tab-heading" href="#${PANE_ID}"><span class="text-lead">Subplaces</span></a>
	</li>`
	const pane = html`<div class="tab-pane btr-subplaces" id="${PANE_ID}"></div>`
	const spinner = html`<div class="btr-subplaces-loading">
		<span class="spinner spinner-default"></span>
	</div>`
	pane.append(spinner)

	let loading: Promise<void> | null = null

	const load = () =>
		(loading ??= (async () => {
			pane.replaceChildren(spinner)

			// The first page again only when there are more, to keep the list in one order.
			const all = first?.next ? await pages(api.develop.places, { universeId }) : first?.items

			if (signal.aborted) {
				return
			}

			if (!all) {
				// Opening the tab again tries again.
				loading = null
				pane.replaceChildren(
					html`<p class="section-content-off btr-store-empty">
						Couldn't load this experience's places.
					</p>`,
				)
				return
			}

			fillPane(pane, parsePlaces(all), withSort)
		})())

	on(tab, "click", (event: MouseEvent) => {
		event.preventDefault()
		openTab(tab, pane)
		void load()
	})

	watch(
		"#horizontal-tabs",
		(tabs) => {
			const content = tabs.parentElement?.querySelector(".tab-content")

			if (!content || tabs.querySelector("#tab-btr-subplaces")) {
				return
			}

			tabs.append(tab)
			content.append(pane)

			if (location.hash === TAB_HASH) {
				openTab(tab, pane)
				void load()
			}
		},
		{ signal, once: true },
	)
}

export const subplacesFeature = defineFeature({
	id: "subplaces",
	settings: ["gamedetails.enabled", "gamedetails.subplaces"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const universeId = await gameUniverseId(ctx)

		if (universeId) {
			await addSubplaces(universeId, !!ctx.settings.get("gamedetails.subplacesSort"), ctx.signal)
		}
	},
})
