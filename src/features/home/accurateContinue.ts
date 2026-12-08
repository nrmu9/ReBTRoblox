import { api, orNull } from "@/api"
import { thumbnails } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { must } from "@/util"
import { injectScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { pageEvent } from "@/platform/pageEvents"
import {
	orderByRecent,
	parseRecentGames,
	shortCount,
	votePercent,
	type RecentGame,
} from "@/features/home/continueOrder"
import { find, req, toArray } from "@/dom/query"
import { isHidden } from "@/features/hiding/rules"
import { currentRules } from "@/features/hiding/store"
import { HomeTopic } from "@/api/enums"

// Cards are ordered with CSS so Roblox's own rendering of the row is left alone.

// Every card in the row links with the row's topic id in any language.
const CONTINUE_CARD = `a.game-card-link[href*="gameSetTypeId=${HomeTopic.Continue}"]`
/** Most cards added per update for games played since the row was drawn. */
const MOST_NEW_CARDS = 2
/** Minimum gap between refreshes when coming back to the tab. */
const REFRESH_GAP = 4000
const ICON_SIZE = "256x256"

const continueOrderEvent = pageEvent("continueOrder", { map: parseRecentGames })

const universeIdOf = (card: Element): number | null => {
	const link = find(card, "a.game-card-link")

	if (!link) {
		return null
	}

	const id = Number(link.id || new URL(link.href, location.href).searchParams.get("universeId"))
	return Number.isSafeInteger(id) && id > 0 ? id : null
}

const slug = (name: string) =>
	name
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 50) || "game"

const loadIcon = async (card: HTMLElement, universeId: number) => {
	const thumb = await thumbnails.lookup({
		type: "GameIcon",
		id: universeId,
		size: ICON_SIZE,
		format: "Webp",
	})
	const url = thumb?.imageUrl

	if (url?.startsWith("https://")) {
		req(card, "img").src = url
	}
}

const newCard = (game: RecentGame): HTMLElement => {
	const href = `https://www.roblox.com/games/${game.rootPlaceId}/${slug(game.name)}?gameSetTypeId=${HomeTopic.Continue}&universeId=${game.universeId}`

	const card = html`<li class="list-item game-card game-tile btr-continue-card">
		<div class="game-card-container" data-testid="game-tile">
			<a href="${href}" class="game-card-link" id="${game.universeId}">
				<div class="game-card-thumb-container">
					<span class="thumbnail-2d-container float-left overflow-hidden game-tile-thumb">
						<img class="size-full" alt="${game.name}" />
					</span>
				</div>
				<div class="game-card-name game-name-title" title="${game.name}">${game.name}</div>
				<div class="game-card-info" data-testid="game-tile-stats">
					<span class="info-label icon-votes-gray"></span>
					<span class="info-label vote-percentage-label"
						>${votePercent(game.totalUpVotes, game.totalDownVotes)}</span
					>
					<span class="info-label icon-playing-counts-gray"></span>
					<span class="info-label playing-counts-label">${shortCount(game.playerCount)}</span>
				</div>
			</a>
		</div>
	</li>`

	void loadIcon(card, game.universeId)
	return card
}

/** Returns how many cards it added. */
const orderRow = (games: RecentGame[], maxNew: number) => {
	const list = document.querySelector(CONTINUE_CARD)?.closest("ul")

	if (!list) {
		return 0
	}

	const rules = currentRules()

	if (rules) {
		games = games.filter(
			(game) => !isHidden(rules, { kind: "game", id: game.universeId, name: game.name }),
		)
	}

	const cards = toArray(list.children).filter((child): child is HTMLElement => child instanceof HTMLElement)
	const byId = new Map(games.map((game) => [game.universeId, game]))
	let added = 0

	const ordered = orderByRecent(
		cards,
		universeIdOf,
		games.map((game) => game.universeId),
		(universeId) => {
			const card = newCard(must(byId.get(universeId), "continue game"))
			list.append(card)
			added++
			return card
		},
		maxNew,
	)

	let moved = false

	for (const [index, card] of ordered.entries()) {
		if (card.style.order !== String(index)) {
			card.style.order = String(index)
			moved = true
		}
	}

	// The newest game is first, so the row scrolls back to its start.
	if (moved) {
		const scroller = list.closest(".horizontally-scrollable")

		if (scroller) {
			scroller.scrollLeft = 0
		}
	}

	return added
}

export const initAccurateContinue = (): void => {
	let games: RecentGame[] | null = null
	// Added cards also match the watch below. newLeft keeps that pass from adding more.
	let newLeft = 0
	let pending = false

	// Cards arrive one by one, so ordering waits until they are all in.
	const schedule = () => {
		if (games && !pending) {
			pending = true

			queueMicrotask(() => {
				pending = false

				if (games && SETTINGS.get("home.accurateContinue")) {
					newLeft -= orderRow(games, newLeft)
				}
			})
		}
	}

	const setGames = (list: RecentGame[] | null) => {
		if (list) {
			games = list
			newLeft = MOST_NEW_CARDS
			schedule()
		}
	}

	injectScript.listen(continueOrderEvent, setGames)

	injectScript.send("replayContinueOrder")

	watch(CONTINUE_CARD, schedule)

	let lastAsked = Date.now()

	const refresh = async () => {
		if (
			document.hidden ||
			!SETTINGS.get("home.accurateContinue") ||
			!SETTINGS.get("home.accurateContinueRefresh") ||
			Date.now() - lastAsked < REFRESH_GAP
		) {
			return
		}

		lastAsked = Date.now()
		setGames(await orNull(api.search.landing({ sessionId: crypto.randomUUID() })))
	}

	document.addEventListener("visibilitychange", refresh)
	window.addEventListener("focus", refresh)
}

// Set up once per document because its page world listener can't be removed.
let started = false

export const accurateContinueFeature = defineFeature({
	id: "accurateContinue",
	pages: "home",
	page: { name: "accurateContinue", eager: true },
	live: false,
	run() {
		if (!started) {
			started = true
			initAccurateContinue()
		}
	},
})
