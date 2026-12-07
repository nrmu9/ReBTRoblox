import { defineFeature } from "@/runtime/define"
import { isId } from "@/platform/pageInput"
import { routePlaceId } from "@/features/game/dom"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import { SETTINGS } from "@/platform/settings"
import { getCachedServerLocation, lookupsKept, SERVER_DETAILS_KEY } from "@/features/servers/serverDetails"
import { robloxDataCenters } from "@/features/servers/locations"
import { findServerInRegion } from "@/features/servers/regionFinder"
import { spinner } from "@/ui/spinner"
import { stateLayer } from "@/ui/stateLayer"
import {
	groupRegions,
	pickName,
	pickOf,
	placeLabel,
	placeOf,
	shortPick,
	uniquePlaces,
	type RegionPick,
	type RegionPlace,
} from "@/features/servers/regions"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { findAll, req, find } from "@/dom/query"

const PICK = "gamedetails.preferredRegion"
const SEEN = "serverRegionsSeen"
const MAX_SEEN = 300
const LOOKUP_KEY = `${btrLocalStorage.keyPrefix}${SERVER_DETAILS_KEY}`
const STATUS_TIME = 8e3
/** Roblox takes a moment to start, so a second click soon after doesn't join twice. */
const JOIN_COOLDOWN = 4e3
const PLAY_BUTTON = `[data-testid="play-button"]`

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none text-label-large height-1200 bg-action-emphasis content-action-emphasis"

// Read again only once a new lookup is kept, as it walks every key in storage.
let placesRead: { list: RegionPlace[]; lookups: number } | null = null

/** Regions come from lookups: Roblox's own data centers, plus every place a lookup has found. */
const knownPlaces = (): RegionPlace[] => {
	if (placesRead?.lookups !== lookupsKept()) {
		placesRead = { list: readPlaces(), lookups: lookupsKept() }
	}

	return placesRead.list
}

const readPlaces = (): RegionPlace[] => {
	const stored = btrLocalStorage.getItem<RegionPlace[]>(SEEN)
	const seen = Array.isArray(stored) ? stored : []
	const keys: string[] = []

	for (let index = 0; index < localStorage.length; index++) {
		const key = localStorage.key(index)

		if (key?.startsWith(LOOKUP_KEY)) {
			keys.push(key.slice(LOOKUP_KEY.length))
		}
	}

	const found = keys.map((jobId) => placeOf(getCachedServerLocation(jobId)))
	const places = uniquePlaces(
		[...robloxDataCenters().map(placeOf), ...seen, ...found].filter(
			(place): place is RegionPlace => !!place?.code && !!place.city,
		),
	)

	if (places.length !== seen.length) {
		btrLocalStorage.setItem(SEEN, places.slice(0, MAX_SEEN))
	}

	return places
}

const readPick = (): RegionPick => String(SETTINGS.get(PICK) ?? "")

const menuItem = (pick: RegionPick, label: string, chosen: RegionPick, nested = false) =>
	html`<button
		type="button"
		role="menuitemradio"
		aria-checked="${String(pick === chosen)}"
		class="btr-region-menu-item relative clip group/interactable cursor-pointer flex items-center gap-small width-full text-body-medium content-default ${
			nested ? "btr-region-menu-city" : ""
		}"
		data-pick="${pick}"
	>
		<span class="text-truncate-end text-no-wrap">${label}</span>
		<span class="icon icon-regular-check size-400 btr-region-menu-check" aria-hidden="true"></span>
	</button>`

const buildMenu = (chosen: RegionPick) => {
	const menu = html`<div
		class="btr-region-menu bg-surface-100 radius-medium stroke-muted stroke-standard shadow-transient-high"
		role="menu"
		aria-label="Preferred region"
	>
		<div class="btr-region-menu-head text-caption-medium content-muted">Preferred region</div>
	</div>`

	menu.append(menuItem("", "Best (Roblox picks)", chosen))

	for (const continent of groupRegions(knownPlaces())) {
		menu.append(
			html`<div class="btr-region-menu-group text-caption-medium content-muted" role="presentation">
				${continent.name}
			</div>`,
		)

		for (const country of continent.countries) {
			menu.append(menuItem(country.code, country.name, chosen))

			if (country.cities.length > 1) {
				for (const place of country.cities) {
					menu.append(menuItem(pickOf(place, true), placeLabel(place), chosen, true))
				}
			}
		}
	}

	for (const item of findAll(menu, ".btr-region-menu-item")) {
		item.prepend(stateLayer())
	}

	return menu
}

export const initRegionPlay = (placeId: number, signal: AbortSignal) => {
	let search: AbortController | null = null
	let statusTimer: ReturnType<typeof setTimeout> | undefined
	let menu: HTMLElement | null = null
	let menuOpen: AbortController | null = null
	let joinedAt = 0

	const control = html`<div class="btr-region-play" role="group" aria-label="Play in a region">
		<button type="button" class="${BUTTON} radius-medium btr-region-play-go">
			<span class="flex items-center gap-xsmall">
				<span
					class="icon icon-filled-globe-simplified size-600 btr-region-play-globe"
					aria-hidden="true"
				></span>
				<span class="btr-region-play-code"></span>
			</span>
		</button>
		<button
			type="button"
			class="${BUTTON} radius-medium btr-region-play-more"
			aria-haspopup="menu"
			aria-expanded="false"
			title="Choose a region"
			aria-label="Choose a region"
		>
			<span
				class="icon icon-filled-globe-simplified size-500 btr-region-play-more-globe"
				aria-hidden="true"
			></span>
			<span class="icon icon-regular-chevron-large-down size-400" aria-hidden="true"></span>
		</button>
	</div>`

	const status = html`<div class="btr-region-play-status text-body-small content-muted" role="status">
		<span class="btr-region-play-status-text"></span>
		<button type="button" class="btr-region-play-anyway text-link" hidden>Play anyway</button>
	</div>`

	const go = req<HTMLButtonElement>(control, ".btr-region-play-go")
	const more = req<HTMLButtonElement>(control, ".btr-region-play-more")
	const anyway = req<HTMLButtonElement>(status, ".btr-region-play-anyway")

	req(go, ".btr-region-play-code").before(spinner(24, "btr-region-play-spinner"))

	for (const button of [go, more]) {
		button.prepend(stateLayer())
	}

	const showStatus = (text: string, fallback = false, hideAfter = 0) => {
		clearTimeout(statusTimer)
		status.hidden = !text
		req(status, ".btr-region-play-status-text").textContent = text
		anyway.hidden = !fallback

		if (hideAfter) {
			statusTimer = setTimeout(() => (status.hidden = true), hideAfter)
		}
	}

	const render = () => {
		const pick = readPick()
		const name = pick ? pickName(pick, knownPlaces()) : ""
		const searching = !!search

		control.dataset["state"] = searching ? "searching" : "idle"
		// With no region picked, the menu button alone stands beside Play.
		control.toggleAttribute("data-picked", !!pick || searching)
		more.title = pick ? "Choose a region" : "Play in a region you choose"
		req(control, ".btr-region-play-code").textContent = pick ? shortPick(pick) : ""
		go.title = searching
			? "Stop finding a server"
			: pick
				? `Play in ${name}`
				: "Play in a region you choose"
		go.setAttribute("aria-label", go.title)
	}

	const closeMenu = () => {
		menu?.remove()
		menu = null
		more.setAttribute("aria-expanded", "false")
		menuOpen?.abort()
		menuOpen = null
	}

	const onOutside = (ev: MouseEvent) => {
		if (menu && !menu.contains(ev.target as Node) && !control.contains(ev.target as Node)) {
			closeMenu()
		}
	}

	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			ev.stopPropagation()
			closeMenu()
			more.focus()
		}
	}

	const openMenu = () => {
		if (menu) {
			closeMenu()
			return
		}

		const opened = buildMenu(readPick())
		menu = opened
		more.setAttribute("aria-expanded", "true")

		on(opened, "click", (ev: MouseEvent) => {
			const item = (ev.target as Element).closest<HTMLElement>(".btr-region-menu-item")

			if (item) {
				SETTINGS.set(PICK, item.dataset["pick"] ?? "")
				showStatus("")
				closeMenu()
				render()
			}
		})

		// On the body, so no box of Roblox's can clip it.
		const rect = control.getBoundingClientRect()
		opened.style.top = `${rect.bottom + window.scrollY + 4}px`
		opened.style.right = `${document.documentElement.clientWidth - rect.right - window.scrollX}px`
		document.body.append(opened)
		// Not scrollIntoView, which would scroll the page too.
		const checked = find<HTMLElement>(opened, `[aria-checked="true"]`)
		opened.scrollTop = checked ? checked.offsetTop - opened.clientHeight / 2 : 0

		menuOpen = new AbortController()
		document.addEventListener("mousedown", onOutside, { capture: true, signal: menuOpen.signal })
		document.addEventListener("keydown", onKey, { capture: true, signal: menuOpen.signal })
	}

	const stop = () => {
		search?.abort()
		search = null
		showStatus("")
		render()
	}

	const play = async () => {
		if (search) {
			stop()
			return
		}

		const pick = readPick()

		if (Date.now() - joinedAt < JOIN_COOLDOWN) {
			return
		}

		if (!pick) {
			openMenu()
			return
		}

		const name = pickName(pick, knownPlaces())
		const current = (search = new AbortController())
		render()
		showStatus(`Finding a server in ${name}…`)

		const found = await findServerInRegion(placeId, pick, current.signal, (checked) =>
			showStatus(`Finding a server in ${name}… ${checked} checked`),
		)

		// Stopping already put the button back.
		if (current.signal.aborted) {
			return
		}

		search = null
		render()

		if (found) {
			const place = placeOf(found.location)
			const where = place ? pickName(pickOf(place, true), [place]) : name
			showStatus(`Joining a server in ${where}`, false, STATUS_TIME)
			joinedAt = Date.now()
			injectScript.call("gamedetailsJoinServer", placeId, found.jobId)
		} else {
			showStatus(`Couldn't find a server in ${name} with room.`, true)
		}
	}

	on(go, "click", () => void play())
	on(more, "click", openMenu)
	on(anyway, "click", () => {
		showStatus("")
		document.querySelector<HTMLElement>(`#game-details-play-button-container ${PLAY_BUTTON}`)?.click()
	})

	signal.addEventListener(
		"abort",
		() => {
			search?.abort()
			closeMenu()
			clearTimeout(statusTimer)
		},
		{ once: true },
	)

	const stopWatching = SETTINGS.onChange(PICK, render)
	signal.addEventListener("abort", stopWatching, { once: true })

	showStatus("")
	render()

	// Roblox can redraw the button row, which takes the control with it.
	watch(
		`#game-details-play-button-container ${PLAY_BUTTON}`,
		(button) => {
			const container = button.parentElement

			if (container && !container.contains(control)) {
				button.after(control)
				container.after(status)
			}
		},
		{ signal },
	)
}

export const regionPlayFeature = defineFeature({
	id: "regionPlay",
	settings: ["gamedetails.enabled", "gamedetails.regionPlay"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const placeId = routePlaceId(ctx)

		if (isId(placeId) && (await loggedInUserPromise) > 0) {
			initRegionPlay(placeId, ctx.signal)
		}
	},
})
