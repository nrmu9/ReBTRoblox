import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { isId } from "@/platform/pageInput"
import { SETTINGS } from "@/platform/settings"
import { flipBookmark, getBookmarkLists, onBookmarksChange } from "@/features/bookmarks/store"
import { listsHolding } from "@/features/bookmarks/list"
import { openListMenu } from "@/features/bookmarks/listMenu"
import { closeMenu } from "@/ui/menu"
import { getPlaceInfo, type PlaceInfo } from "@/features/quickPlay/details"
import { closeServerMenu, openServerMenu } from "@/features/quickPlay/menu"
import { hideFromTile } from "@/features/hiding/sweep"
import { stateLayer } from "@/ui/stateLayer"
import { on } from "@/dom/events"
import { req, find } from "@/dom/query"

// One listener on the document; a tile gets its buttons the first time it's hovered.

// The last is the ReBTRoblox profile's own game list.
const TILE_LINK =
	'a.game-card-link[href*="/games/"], a.sdui-game-tile-wrapper[href*="/games/"], a.sdui-game-tile-primary[href*="/games/"], a.btr-game-thumb-container[href*="/games/"]'

const THUMB =
	".game-card-thumb-container, .featured-game-icon-container, [data-testid='sdui-tile-image-container'], .sdui-tile-image-container"

/** Search's top result already has Roblox's own Play or price button. */
const NATIVE_PLAY = "[data-testid='play-button'], [data-testid='play-purchase-button']"

/** Long enough that sweeping the mouse across a row asks about nothing. */
const HOVER_INTENT_MS = 120

/** Tiles React threw away are forgotten once this many were set up. */
const PRUNE_AT = 200

const PLAY_BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-800 padding-x-small bg-action-emphasis content-action-emphasis"

const ICON_BUTTON =
	"foundation-web-icon-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center padding-none stroke-none select-none size-800 radius-medium bg-over-media-100"

interface Tile {
	link: HTMLAnchorElement
	overlay: HTMLElement
	placeId: number
	universeId: number | null
	info: PlaceInfo | null
}

const tiles = new WeakMap<HTMLAnchorElement, Tile>()
const shown = new Set<Tile>()

const placeIdOf = (href: string): number | null => {
	const match = /\/games\/(\d+)/.exec(new URL(href, location.href).pathname)
	const id = match ? Number(match[1]) : NaN
	return isId(id) ? id : null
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
	const button = req<HTMLButtonElement>(tile.overlay, ".btr-qp-play")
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
	const button = find<HTMLButtonElement>(tile.overlay, ".btr-qp-bookmark")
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
	}

	return info
}

/** Roblox's own handlers on the tile would also open the game page. */
const keepFromTile = (ev: Event) => ev.stopPropagation()

const makeOverlay = (tile: Omit<Tile, "overlay">, myId: number): HTMLElement => {
	const overlay = html`<div class="btr-qp" data-btr-quick-play="">
		<button type="button" class="${PLAY_BUTTON} btr-qp-play">
			<span class="btr-qp-play-label flex items-center gap-xsmall"></span>
		</button>
	</div>`

	for (const type of ["click", "pointerdown", "mousedown", "mouseup", "auxclick", "keydown"]) {
		overlay.addEventListener(type, keepFromTile)
	}

	const play = req<HTMLButtonElement>(overlay, ".btr-qp-play")
	play.prepend(stateLayer())

	on(play, "click", (ev: MouseEvent) => {
		const full = tiles.get(tile.link)

		// Paid games open their page, where Roblox sells access.
		if (full?.info?.state === "buy") {
			return
		}

		ev.preventDefault()
		closeServerMenu()
		injectScript.call("quickPlayJoin", tile.placeId)
	})

	if (SETTINGS.get("general.quickPlayServers") && myId > 0) {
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

		servers.prepend(stateLayer())
		on(servers, "click", (ev: MouseEvent) => {
			ev.preventDefault()

			if (servers.getAttribute("aria-expanded") === "true") {
				closeServerMenu()
				return
			}

			overlay.classList.add("btr-qp-open")
			openServerMenu(servers, tile.placeId, myId, () => overlay.classList.remove("btr-qp-open"))
		})

		overlay.append(servers)
	}

	if (SETTINGS.get("general.bookmarks")) {
		const bookmark = html<HTMLButtonElement>`<button type="button" class="${ICON_BUTTON} btr-qp-bookmark">
			<span class="icon btr-icon-bookmark size-500 content-emphasis"></span>
		</button>`

		bookmark.prepend(stateLayer())
		on(bookmark, "click", async (ev: MouseEvent) => {
			ev.preventDefault()
			const full = tiles.get(tile.link)
			const info = full?.info ?? (full ? await load(full) : null)

			if (!info) {
				return
			}

			const game = { universeId: info.universeId, rootPlaceId: info.rootPlaceId, name: info.name }

			// With one list it stays a one-click toggle; with more, the menu asks which.
			if (getBookmarkLists().length === 1) {
				flipBookmark(game)
			} else if (bookmark.getAttribute("aria-expanded") === "true") {
				closeMenu()
			} else {
				closeServerMenu()
				overlay.classList.add("btr-qp-open")
				openListMenu(bookmark, game, () => overlay.classList.remove("btr-qp-open"))
			}
		})

		overlay.append(bookmark)
	}

	// A profile's own list isn't filtered, so it doesn't offer it.
	if (SETTINGS.get("general.hiding") && !tile.link.classList.contains("btr-game-thumb-container")) {
		const hide = html<HTMLButtonElement>`<button
			type="button"
			class="${ICON_BUTTON} btr-qp-hide"
			title="Hide this game"
			aria-label="Hide this game"
		>
			<span class="icon btr-icon-hide size-500 content-emphasis"></span>
		</button>`

		hide.prepend(stateLayer())
		on(hide, "click", async (ev: MouseEvent) => {
			ev.preventDefault()
			const full = tiles.get(tile.link)
			const info = full?.info ?? (full ? await load(full) : null)

			if (info) {
				hideFromTile(tile.link, info)
			}
		})

		overlay.append(hide)
	}

	return overlay
}

const setUp = (link: HTMLAnchorElement, myId: number): Tile | null => {
	const existing = tiles.get(link)

	if (existing?.overlay.isConnected) {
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
	return tile
}

// A tile set up before the account is known would never get its servers button.
export const initQuickPlay = (myIdPromise: Promise<number>): void => {
	void myIdPromise.then((myId) => listenForTiles(myId))
}

const listenForTiles = (myId: number): void => {
	let hovered: HTMLAnchorElement | null = null
	let intent: ReturnType<typeof setTimeout> | undefined

	const enter = (ev: Event) => {
		const link = (ev.target as Element | null)?.closest?.<HTMLAnchorElement>(TILE_LINK)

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

	const leave = (ev: Event) => {
		const related = (ev as PointerEvent).relatedTarget as Node | null

		if (hovered && !hovered.contains(related)) {
			hovered = null
			clearTimeout(intent)
		}
	}

	document.addEventListener("pointerover", enter, { passive: true })
	document.addEventListener("pointerout", leave, { passive: true })
	document.addEventListener("focusin", enter)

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
