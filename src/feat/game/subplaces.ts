import { dateSince } from "@/core/date"
import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { formatNumber, getJson } from "@/core/util"
import { clockFormat } from "@/feat/clock"
import { loadIcons } from "@/feat/game/icons"
import {
	matchesSearch,
	parsePlaces,
	PLACE_SORTS,
	sortPlaces,
	type PlaceSort,
	type UniversePlace,
} from "@/feat/game/listSort"
import { getPlaceVersions } from "@/feat/game/placeVersion"
import { formatUrlName } from "@/pages/common"
import { allPages, cursorParam } from "@/rbx/requests"

// Subplaces: a tab beside Servers, Store and Recommended listing every place
// in the game, each linking to its own page. The first page of places is
// asked for with the page, to know whether there is more than the one place
// at all; the rest, the icons and the versions when the tab is opened.

/** Cards shown at first and added by each See More: two rows of six. */
const PAGE_SIZE = 12

const PANE_ID = "btr-subplaces"

/** Where Roblox's tabs keep the open one in the address, so a reload opens it again. */
const TAB_HASH = `#!/${PANE_ID}`

/** Roblox gives up to 100 places a page. */
const placesUrl = (universeId: number) => (cursor: string) =>
	`https://develop.roblox.com/v2/universes/${universeId}/places?limit=100${cursorParam(cursor)}`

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
					title="${new Date(place.updated).$format(`MMM D, YYYY, ${clockFormat()}`)}"
					>Updated ${dateSince(place.updated)}</span
				>
			</div>
		</a>
	</div>`

	if (place.isRoot) {
		card.$req(".btr-place-info").append(html`<span class="info-label">Start Place</span>`)
	}

	return card
}

/** Puts the list of places in the tab's pane, in place of its spinner. */
const fillPane = (pane: HTMLElement, places: UniversePlace[], withSort: boolean) => {
	const content = html`<div class="btr-subplaces-content">
		<div class="container-header btr-store-header">
			<h2>Subplaces <span class="btr-store-count text-label">${formatNumber(places.length)}</span></h2>
			<div class="btr-store-controls">
				<input
					type="text"
					class="input-field form-control btr-store-search"
					placeholder="Search places"
					aria-label="Search places"
				/>
			</div>
		</div>
		<div class="btr-place-cards"></div>
		<p class="section-content-off btr-store-empty" hidden>No places match your search.</p>
		<button type="button" class="btn-control-md btn-full-width btr-store-more" hidden>See More</button>
	</div>`

	const search = content.$req<HTMLInputElement>(".btr-store-search")
	const select = html<HTMLSelectElement>`<select
		class="input-field rbx-select select-option"
		aria-label="Sort places"
	></select>`
	const list = content.$req(".btr-place-cards")
	const empty = content.$req(".btr-store-empty")
	const more = content.$req<HTMLButtonElement>(".btr-store-more")

	for (const [value, label] of Object.entries(PLACE_SORTS)) {
		select.append(html`<option value="${value}">${label}</option>`)
	}

	if (withSort) {
		const group = html`<div class="rbx-select-group select-group"></div>`
		group.append(select)
		content.$req(".btr-store-controls").append(group)
	}

	const versions = new Map<number, number>()
	let matching: UniversePlace[] = []
	let shown = 0

	const showMore = async () => {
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
			cards.get(placeId)?.$find<HTMLImageElement>("img")?.setAttribute("src", url)
		})

		const unknown = page.filter((place) => !versions.has(place.id)).map((place) => place.id)

		for (const [placeId, version] of await getPlaceVersions(unknown)) {
			versions.set(placeId, version)
		}

		for (const [placeId, card] of cards) {
			const version = versions.get(placeId)

			if (version) {
				card.$req(".btr-place-version").textContent = `Version ${version}`
			}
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
		void showMore()
	}

	search.$on("input", update)
	select.$on("change", update)
	more.$on("click", () => void showMore())
	update()

	pane.replaceChildren(content)
}

/**
 * Shows `pane` as the open tab, as Roblox's tabs switch. Roblox's own handler
 * does the same when it has bound itself to the tab, as it does to every tab
 * on the page when it sets them up; opening any other tab closes this one
 * through it too.
 */
const openTab = (tab: HTMLElement, pane: HTMLElement) => {
	// Array.prototype rather than for...of: Firefox content scripts can't
	// iterate page DOM lists.
	for (const active of [tab, pane]) {
		Array.prototype.forEach.call(active.parentElement?.children ?? [], (other: Element) =>
			other.classList.toggle("active", other === active),
		)
	}

	// Kept in the address like Roblox's tabs, without a hashchange for it to answer.
	history.replaceState(history.state, "", TAB_HASH)
}

export const addSubplaces = async (universeId: number, withSort: boolean, signal: AbortSignal) => {
	const url = placesUrl(universeId)
	const first = await getJson(url(""))
	const firstPlaces = parsePlaces(first?.data)

	// A game of one place has nothing to list.
	if (signal.aborted || (firstPlaces.length < 2 && !first?.nextPageCursor)) {
		return
	}

	// Roblox's tab handler opens the pane its link points at.
	const tab = html`<li class="rbx-tab btr-tab" id="tab-btr-subplaces">
		<a class="rbx-tab-heading" href="#${PANE_ID}"><span class="text-lead">Subplaces</span></a>
	</li>`
	const pane = html`<div class="tab-pane btr-subplaces" id="${PANE_ID}">
		<div class="btr-subplaces-loading"><span class="spinner spinner-default"></span></div>
	</div>`

	let loaded = false

	const load = async () => {
		if (loaded) {
			return
		}

		loaded = true

		// The first page again only when there are more, to keep the list in one order.
		const places = first?.nextPageCursor ? parsePlaces(await allPages(url)) : firstPlaces

		if (!signal.aborted) {
			fillPane(pane, places, withSort)
		}
	}

	tab.$on("click", (event: MouseEvent) => {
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
