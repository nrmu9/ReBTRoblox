import { defineFeature } from "@/runtime/define"
import { find } from "@/dom/query"
import { isId } from "@/platform/pageInput"
import { flipHidden } from "@/features/hiding/actions"
import {
	entryKey,
	isHidden,
	parseEntry,
	type HideEntry,
	type HideRules,
	type HideSubject,
} from "@/features/hiding/rules"
import { currentRules, onListsChange } from "@/features/hiding/store"

// The page world filters Roblox's answers before they're drawn (src/pageWorld/hiding.ts).
// This only updates tiles already drawn when something is hidden or shown again.

// An attribute, since React rewrites the tiles' class names as they're hovered.
const HIDDEN_ATTR = "data-btr-hidden"
const MARK = "data-btr-hidden-as"

/** A game's whole place in its row or grid, so hiding it leaves no gap. */
const GAME_TILE =
	"li[data-testid='wide-game-tile'], li.game-card, [data-testid^='sdui-grid-cell'], .game-carousel > .grid-item-container"
const GAME_LINK = 'a[href*="/games/"]'
const GAME_NAME = ".game-card-name, [data-testid='game-tile-title'], .sdui-game-tile-title"
const ITEM_CARD = ".item-card-container"

const idFrom = (value: string | null | undefined): number | null => {
	const id = Number(value)
	return value && isId(id) ? id : null
}

const gameOf = (tile: Element): HideSubject | null => {
	const marked = parseEntry(tile.getAttribute(MARK) ?? "")
	const link = find(tile, GAME_LINK)

	if (!link) {
		return null
	}

	const id =
		idFrom(link.id) ??
		idFrom(new URL(link.href, location.href).searchParams.get("universeId")) ??
		(tile.matches("li[data-testid='wide-game-tile']") ? idFrom(tile.id) : null) ??
		(marked?.kind === "game" ? marked.id : null)

	return id ? { kind: "game", id, name: tile.querySelector(GAME_NAME)?.textContent?.trim() ?? null } : null
}

const CREATOR_PATH = /\/(users|groups|communities)\/(\d+)/

const itemOf = (card: Element): HideSubject | null => {
	const link = card.querySelector<HTMLAnchorElement>(
		"a.item-card-link, a[href*='/catalog/'], a[href*='/bundles/']",
	)
	const path = /\/(catalog|bundles)\/(\d+)/.exec(link ? new URL(link.href, location.href).pathname : "")
	const id = idFrom(path?.[2])

	if (!path || !id) {
		return null
	}

	const creatorPath = CREATOR_PATH.exec(card.querySelector<HTMLAnchorElement>(".creator-name")?.href ?? "")
	const creatorId = idFrom(creatorPath?.[2])
	const creator: HideEntry | null = creatorId
		? { kind: creatorPath?.[1] === "users" ? "user" : "group", id: creatorId }
		: null

	return {
		kind: path[1] === "bundles" ? "bundle" : "asset",
		id,
		name: card.querySelector(".item-card-name")?.textContent?.trim() ?? null,
		creator,
	}
}

/** The card's place in its list: a recommendations row's item, or the Marketplace grid's cell. */
const itemTileOf = (card: Element): Element | null => {
	const listItem = card.closest(".item-card.list-item")

	if (listItem) {
		return listItem
	}

	const container = card.closest(".catalog-item-container")
	return container?.parentElement?.parentElement?.matches("ul") ? container.parentElement : container
}

const show = (tile: Element, subject: HideSubject | null, rules: HideRules | null) => {
	const hidden = !!rules && !!subject && isHidden(rules, subject)

	if (hidden !== tile.hasAttribute(HIDDEN_ATTR)) {
		tile.toggleAttribute(HIDDEN_ATTR, hidden)
	}
}

const sweep = () => {
	const rules = currentRules()
	const tiles = document.querySelectorAll(GAME_TILE)

	for (let i = 0; i < tiles.length; i++) {
		const tile = tiles[i]!
		show(tile, gameOf(tile), rules)
	}

	const cards = document.querySelectorAll(ITEM_CARD)

	for (let i = 0; i < cards.length; i++) {
		const card = cards[i]!
		const tile = itemTileOf(card)

		if (tile) {
			show(tile, itemOf(card), rules)
		}
	}
}

/** From a game tile's hover buttons. */
export const hideFromTile = (
	link: Element,
	game: { universeId: number; rootPlaceId: number; name: string },
) => {
	const entry: HideEntry = { kind: "game", id: game.universeId }
	// Search's tiles don't carry the universe id, so the tile is told which game it is.
	link.closest(GAME_TILE)?.setAttribute(MARK, entryKey(entry))
	flipHidden(entry, game.name, game.rootPlaceId)
}

export const hidingSweepFeature = defineFeature({
	id: "hidingSweep",
	settings: "general.hiding",
	pages: "www",
	run({ signal }) {
		const stop = onListsChange(sweep)

		signal.addEventListener(
			"abort",
			() => {
				stop()
				const hidden = document.querySelectorAll(`[${HIDDEN_ATTR}]`)

				for (let i = 0; i < hidden.length; i++) {
					hidden[i]!.removeAttribute(HIDDEN_ATTR)
				}
			},
			{ once: true },
		)
	},
})
