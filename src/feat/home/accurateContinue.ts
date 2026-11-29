import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { injectScript } from "@/core/messaging"
import { getJson } from "@/core/util"
import { SETTINGS } from "@/feat/settings"
import {
	CONTINUE_TOPIC_ID,
	orderByRecent,
	parseRecentGames,
	recentGamesOf,
	recentlyVisitedUrl,
	shortCount,
	votePercent,
	type RecentGame,
} from "@/feat/home/continueOrder"

// Accurate Continue, on the drawn row: the page script orders Roblox's answer
// when the Recently Visited list is in first, and this keeps the drawn row in
// that order otherwise, and after you come back from playing. Cards keep
// their place in the page and are ordered with CSS, so Roblox's own drawing
// of the row is never disturbed. A game played since the row was drawn gets a
// card built like Roblox's.

// Every card in the row links with the row's topic, in any language.
const CONTINUE_CARD = `a.game-card-link[href*="gameSetTypeId=${CONTINUE_TOPIC_ID}"]`
/** Cards added for games played since the row was drawn, at most this many each time. */
const MOST_NEW_CARDS = 2
/** Coming back to the tab asks again at most this often. */
const REFRESH_GAP = 4000
const ICON_SIZE = "256x256"

const universeIdOf = (card: Element): number | null => {
	const link = card.querySelector<HTMLAnchorElement>("a.game-card-link")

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

/** Fills in a new card's icon once Roblox has it. */
const loadIcon = async (card: HTMLElement, universeId: number) => {
	const json = await getJson(
		`https://thumbnails.roblox.com/v1/games/icons?universeIds=${universeId}&size=${ICON_SIZE}&format=Webp&isCircular=false`,
	)
	const url = json?.data?.find((item: any) => item?.targetId === universeId)?.imageUrl

	if (typeof url === "string" && url.startsWith("https://")) {
		card.$req<HTMLImageElement>("img").src = url
	}
}

/** A card for a game the row doesn't have, built like Roblox's own Continue cards. */
const newCard = (game: RecentGame): HTMLElement => {
	const href = `https://www.roblox.com/games/${game.rootPlaceId}/${slug(game.name)}?gameSetTypeId=${CONTINUE_TOPIC_ID}&universeId=${game.universeId}`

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

/**
 * Orders the drawn Continue row by `games`, adding cards for at most `maxNew`
 * games it lacks. Answers how many it added.
 */
const orderRow = (games: RecentGame[], maxNew: number) => {
	const list = document.querySelector(CONTINUE_CARD)?.closest("ul")

	if (!list) {
		return 0
	}

	const cards = [...list.children].filter((child): child is HTMLElement => child instanceof HTMLElement)
	const byId = new Map(games.map((game) => [game.universeId, game]))
	let added = 0

	const ordered = orderByRecent(
		cards,
		universeIdOf,
		games.map((game) => game.universeId),
		(universeId) => {
			const card = newCard(byId.get(universeId)!)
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

	// The newest game is first, so the row shows its start again.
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
	// Cards still allowed for the list in hand. The cards added match the
	// watch below too, and ordering again for them adds no more.
	let newLeft = 0
	let pending = false

	// Cards come in one by one, so the row is ordered once they are all in.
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

	injectScript.listen("continueOrder", (list) => setGames(parseRecentGames(list)))

	injectScript.send("replayContinueOrder")

	watch(CONTINUE_CARD, schedule)

	// Back on the tab, such as after playing, the list is asked for again.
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
		setGames(recentGamesOf(await getJson(recentlyVisitedUrl(crypto.randomUUID()))))
	}

	document.addEventListener("visibilitychange", refresh)
	window.addEventListener("focus", refresh)
}
