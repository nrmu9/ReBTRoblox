import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { isId } from "@/platform/pageInput"
import { asPlaceId, type PlaceId } from "@/api/ids"
import { flipBookmark, getBookmarkLists, onBookmarksChange } from "@/features/bookmarks/store"
import { listsHolding } from "@/features/bookmarks/list"
import { openListMenu } from "@/features/bookmarks/listMenu"
import { closeMenu } from "@/ui/menu"
import {
	availableButtons,
	isButtonShown,
	onCardButtonsChange,
	type CardButton,
} from "@/features/quickPlay/buttons"
import { getPlaceInfo, type PlaceInfo } from "@/features/quickPlay/details"
import { closeServerMenu, openServerMenu } from "@/features/quickPlay/menu"
import { hideFromTile } from "@/features/hiding/sweep"
import { stateLayer } from "@/ui/stateLayer"
import { on } from "@/dom/events"
import { closestTo, nodeOf, req, find, findAll } from "@/dom/query"

// One document listener. A tile gets its buttons the first time it's hovered.

// The last selector is the ReBTRoblox profile's game list.
const TILE_LINK =
	'a.game-card-link[href*="/games/"], a.sdui-game-tile-wrapper[href*="/games/"], a.sdui-game-tile-primary[href*="/games/"], a.btr-game-thumb-container[href*="/games/"]'

const THUMB =
	".game-card-thumb-container, .featured-game-icon-container, [data-testid='sdui-tile-image-container'], .sdui-tile-image-container"

/** Search's top result already has Roblox's own Play or price button. */
const NATIVE_PLAY = "[data-testid='play-button'], [data-testid='play-purchase-button']"

/** Long enough that sweeping the mouse across a row sends no requests. */
const HOVER_INTENT_MS = 120

/** Tiles React removed are pruned once this many are tracked. */
const PRUNE_AT = 200

const PLAY_BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-800 padding-x-small bg-action-emphasis content-action-emphasis"

const ICON_BUTTON =
	"foundation-web-icon-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center padding-none stroke-none select-none size-800 radius-medium bg-over-media-100"

interface Tile {
	link: HTMLAnchorElement
	overlay: HTMLElement
	placeId: PlaceId
	universeId: number | null
	info: PlaceInfo | null
}

const tiles = new WeakMap<HTMLAnchorElement, Tile>()
const shown = new Set<Tile>()

const placeIdOf = (href: string): PlaceId | null => {
	const match = /\/games\/(\d+)/.exec(new URL(href, location.href).pathname)
	const id = match ? Number(match[1]) : NaN
	return asPlaceId(id)
}

const universeIdOf = (link: HTMLAnchorElement): number | null => {
	const candidates = [
		link.id,
		new URL(link.href, location.href).searchParams.get("universeId"),
		link.closest("li[data-testid='wide-game-tile']")?.id,
	]

	for (const value of candidates) {
		const id = Number(value)

		if (value && isId(id)) {
			return id
		}
	}

	return null
}

const readableReason = (reason: string) =>
	reason
		? reason
				.replace(/([a-z])([A-Z])/g, "$1 $2")
				.toLowerCase()
				.replace(/^\w/, (letter) => letter.toUpperCase())
		: "Not available right now"

const showPlay = (tile: Tile) => {
	const button = find(tile.overlay, "button.btr-qp-play")

	if (!button) {
		return
	}

	const label = req(button, ".btr-qp-play-label")
	const info = tile.info

	button.disabled = info?.state === "blocked"
	button.dataset["state"] = info?.state ?? "play"

	if (info?.state === "buy") {
		label.replaceChildren(
			html`<span class="icon icon-regular-robux size-400"></span>`,
			html`<span class="text-no-wrap">${info.price.toLocaleString()}</span>`,
		)
		button.title = `Costs ${info.price.toLocaleString()} Robux to play. Opens the game page`
	} else {
		label.replaceChildren(html`<span class="icon icon-filled-play-large size-500"></span>`)
		button.title = info?.state === "blocked" ? `Can't play: ${readableReason(info.reason)}` : "Play"
	}

	button.setAttribute("aria-label", button.title)
}

const showBookmark = (tile: Tile) => {
	const button = find(tile.overlay, "button.btr-qp-bookmark")
	const universeId = tile.info?.universeId ?? tile.universeId

	if (!button) {
		return
	}

	const lists = getBookmarkLists()
	const savedIn = universeId === null ? [] : listsHolding(lists, universeId)
	const saved = savedIn.length > 0
	button.setAttribute("aria-pressed", String(saved))
	button.setAttribute("aria-haspopup", lists.length > 1 ? "menu" : "false")
	button.title = !saved
		? "Bookmark"
		: lists.length > 1
			? `In ${savedIn.map((list) => list.name).join(", ")}`
			: "Remove bookmark"
	button.setAttribute("aria-label", button.title)
	req(button, ".btr-icon-bookmark").classList.toggle("btr-icon-bookmark-filled", saved)
}

const load = async (tile: Tile) => {
	const info = await getPlaceInfo(tile.placeId)

	if (info) {
		tile.info = info
		showPlay(tile)
		showBookmark(tile)
		fit(tile.overlay)
	}

	return info
}

/** Keeps Roblox's tile handlers from also opening the game page. */
const keepFromTile = (ev: Event) => ev.stopPropagation()

const keepOpen = (overlay: HTMLElement) => {
	overlay.classList.add("btr-qp-open")
	return () => overlay.classList.remove("btr-qp-open")
}

type TileBase = Omit<Tile, "overlay">

const infoOf = async (link: HTMLAnchorElement) => {
	const tile = tiles.get(link)
	return tile ? (tile.info ?? (await load(tile))) : null
}

const makePlay = ({ link, placeId }: TileBase) => {
	const play = html<HTMLButtonElement>`<button type="button" class="${PLAY_BUTTON} btr-qp-play">
		<span class="btr-qp-play-label flex items-center gap-xsmall"></span>
	</button>`

	on(play, "click", (ev: MouseEvent) => {
		// Paid games open their page, where Roblox sells access.
		if (tiles.get(link)?.info?.state === "buy") {
			return
		}

		ev.preventDefault()
		closeServerMenu()
		injectScript.call("quickPlayJoin", placeId)
	})

	return play
}

const makeServers = ({ placeId }: TileBase, overlay: HTMLElement, myId: number) => {
	if (myId <= 0) {
		return null
	}

	const servers = html<HTMLButtonElement>`<button
		type="button"
		class="${ICON_BUTTON} btr-qp-servers"
		aria-haspopup="dialog"
		aria-expanded="false"
		aria-label="Private servers"
		title="Private servers"
	>
		<span class="icon icon-regular-chevron-large-down size-400 content-emphasis"></span>
	</button>`

	on(servers, "click", (ev: MouseEvent) => {
		ev.preventDefault()

		if (servers.getAttribute("aria-expanded") === "true") {
			closeServerMenu()
		} else {
			openServerMenu(servers, placeId, myId, keepOpen(overlay))
		}
	})

	return servers
}

const makeBookmark = ({ link }: TileBase, overlay: HTMLElement) => {
	const bookmark = html<HTMLButtonElement>`<button type="button" class="${ICON_BUTTON} btr-qp-bookmark">
		<span class="icon btr-icon-bookmark size-500 content-emphasis"></span>
	</button>`

	on(bookmark, "click", async (ev: MouseEvent) => {
		ev.preventDefault()
		const info = await infoOf(link)

		if (!info) {
			return
		}

		const game = { universeId: info.universeId, rootPlaceId: info.rootPlaceId, name: info.name }

		// One list toggles in one click. More lists open a menu to pick from.
		if (getBookmarkLists().length === 1) {
			flipBookmark(game)
		} else if (bookmark.getAttribute("aria-expanded") === "true") {
			closeMenu()
		} else {
			closeServerMenu()
			openListMenu(bookmark, game, keepOpen(overlay))
		}
	})

	return bookmark
}

const makeHide = ({ link }: TileBase) => {
	// Hiding doesn't filter the profile's game list, so it gets no hide button.
	if (link.classList.contains("btr-game-thumb-container")) {
		return null
	}

	const hide = html<HTMLButtonElement>`<button
		type="button"
		class="${ICON_BUTTON} btr-qp-hide"
		title="Hide this game"
		aria-label="Hide this game"
	>
		<span class="icon btr-icon-hide size-500 content-emphasis"></span>
	</button>`

	on(hide, "click", async (ev: MouseEvent) => {
		ev.preventDefault()
		const info = await infoOf(link)

		if (info) {
			hideFromTile(link, info)
		}
	})

	return hide
}

const MAKE: Record<
	CardButton,
	(tile: TileBase, overlay: HTMLElement, myId: number) => HTMLButtonElement | null
> = { play: makePlay, servers: makeServers, bookmark: makeBookmark, hide: makeHide }

const makeOverlay = (tile: TileBase, myId: number): HTMLElement => {
	const overlay = html`<div class="btr-qp" data-btr-quick-play=""></div>`

	for (const type of ["click", "pointerdown", "mousedown", "mouseup", "auxclick", "keydown"]) {
		overlay.addEventListener(type, keepFromTile)
	}

	for (const name of availableButtons().filter(isButtonShown)) {
		const button = MAKE[name](tile, overlay, myId)

		if (button) {
			button.prepend(stateLayer())
			overlay.append(button)
		}
	}

	return overlay
}

/** Leaves out the last buttons when the card is too narrow for all of them. Play always stays. */
const fit = (overlay: HTMLElement) => {
	const buttons = findAll(overlay, "button")

	for (const button of buttons) {
		button.hidden = false
	}

	for (const button of buttons.toReversed()) {
		if (overlay.scrollWidth <= overlay.clientWidth) {
			return
		}

		button.hidden = !button.classList.contains("btr-qp-play")
	}
}

const setUp = (link: HTMLAnchorElement, myId: number): Tile | null => {
	const existing = tiles.get(link)

	if (existing?.overlay.isConnected) {
		fit(existing.overlay)
		return existing
	}

	const placeId = placeIdOf(link.href)
	const thumb = link.classList.contains("btr-game-thumb-container")
		? link
		: (link.querySelector<HTMLElement>(THUMB) ??
			link.closest(".sdui-game-tile-wrapper")?.querySelector<HTMLElement>(THUMB))

	if (
		!placeId ||
		!thumb ||
		link.closest("[data-testid='event-experience-link']") ||
		link.closest(".game-card-container")?.querySelector(NATIVE_PLAY)
	) {
		return null
	}

	const base = { link, placeId, universeId: universeIdOf(link), info: existing?.info ?? null }
	const tile: Tile = { ...base, overlay: makeOverlay(base, myId) }

	thumb.classList.add("btr-qp-thumb")
	thumb.append(tile.overlay)
	tiles.set(link, tile)

	if (shown.size >= PRUNE_AT) {
		for (const old of shown) {
			if (!old.overlay.isConnected) {
				shown.delete(old)
			}
		}
	}

	shown.add(tile)
	showPlay(tile)
	showBookmark(tile)
	fit(tile.overlay)
	return tile
}

// Tiles set up before the account is known get no servers button.
export const initQuickPlay = (myIdPromise: Promise<number>): void => {
	void myIdPromise.then((myId) => listenForTiles(myId))
}

const listenForTiles = (myId: number): void => {
	let hovered: HTMLAnchorElement | null = null
	let intent: ReturnType<typeof setTimeout> | undefined

	const enter = (ev: Event) => {
		const link = closestTo<HTMLAnchorElement>(ev.target, TILE_LINK)

		if (!link || link === hovered) {
			return
		}

		hovered = link
		clearTimeout(intent)

		const tile = setUp(link, myId)

		if (tile && !tile.info) {
			intent = setTimeout(() => void load(tile), HOVER_INTENT_MS)
		}
	}

	const leave = (ev: PointerEvent) => {
		const related = nodeOf(ev.relatedTarget)

		if (hovered && !hovered.contains(related)) {
			hovered = null
			clearTimeout(intent)
		}
	}

	document.addEventListener("pointerover", enter, { passive: true })
	document.addEventListener("pointerout", leave, { passive: true })
	document.addEventListener("focusin", enter)

	// The next hover draws them again.
	onCardButtonsChange(() => {
		hovered = null

		for (const tile of shown) {
			tile.overlay.remove()
		}

		shown.clear()
	})

	onBookmarksChange(() => {
		for (const tile of shown) {
			if (tile.overlay.isConnected) {
				showBookmark(tile)
			} else {
				shown.delete(tile)
			}
		}
	})
}

export const quickPlayFeature = defineFeature({
	id: "quickPlay",
	settings: "general.quickPlay",
	pages: "www",
	live: false,
	run: () => initQuickPlay(loggedInUserPromise),
})
