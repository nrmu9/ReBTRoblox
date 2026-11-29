import type { InjectedTable } from "@/entries/inject/functions"
import { gameFilter } from "@/entries/inject/home"
import { hijackXHR } from "@/entries/inject/hooks"
import { contentScript } from "@/entries/inject/messaging"
import { settings } from "@/entries/inject/state"
import {
	CONTINUE_TOPIC_ID,
	orderByRecent,
	recentGamesOf,
	recentlyVisitedUrl,
	type RecentGame,
} from "@/feat/home/continueOrder"

// Accurate Continue, in the page: the Recently Visited list is asked for the
// moment Home starts loading, which is well before Roblox asks for its rows,
// so Roblox's own answer can be put in that order before it draws the row.
// If the list comes in later, the content script reorders the drawn row.

// Home, also under a language prefix such as /de/home.
const HOME_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?home\/?$/i

const OMNI_RECOMMENDATION = /^https:\/\/apis\.roblox\.com\/discovery-api\/omni-recommendation$/i

/** A Continue entry for a game Roblox left out of its row, built like Roblox's. */
const entryFor = (universeId: number) => ({
	contentType: "Game",
	contentId: universeId,
	contentStringId: "",
	contentMetadata: {},
	analyticsData: {},
})

/** Puts Roblox's Continue row in the order of `games`, in its answer for Home. */
const reorderAnswer = (json: any, games: RecentGame[]) => {
	const sort = Array.isArray(json?.sorts)
		? json.sorts.find((entry: any) => entry?.topicId === CONTINUE_TOPIC_ID)
		: null

	if (!Array.isArray(sort?.recommendationList)) {
		return
	}

	const metadata = (json.contentMetadata ??= {})
	const known = (metadata.Game ??= {})
	const keep = gameFilter()
	const byId = new Map(games.map((game) => [game.universeId, game]))

	sort.recommendationList = orderByRecent(
		sort.recommendationList,
		(item: any) => (item?.contentType === "Game" ? Number(item.contentId) : null),
		games.map((game) => game.universeId),
		(universeId) => {
			const game = byId.get(universeId)!
			const details = known[universeId] ?? { ...game }

			if (keep && !keep(details)) {
				return null
			}

			known[universeId] = details
			return entryFor(universeId)
		},
	)
}

export const accurateContinueFunctions = {
	accurateContinue: () => {
		if (!HOME_PATH.test(location.pathname)) {
			return
		}

		let games: RecentGame[] | null = null

		void fetch(recentlyVisitedUrl(crypto.randomUUID()), { credentials: "include" })
			.then((res) => (res.ok ? res.json() : null))
			.then((json) => {
				games = recentGamesOf(json)

				if (games) {
					contentScript.send("continueOrder", games)
				}
			})
			.catch(() => {})

		// The content script can start after the list came in.
		contentScript.listen("replayContinueOrder", () => {
			if (games) {
				contentScript.send("continueOrder", games)
			}
		})

		hijackXHR((request: any) => {
			if (request.method !== "POST" || !OMNI_RECOMMENDATION.test(request.url)) {
				return
			}

			request.onResponse.push((json: any) => {
				// Read per answer, so turning it off applies on the next load.
				if (games && settings.home?.accurateContinue !== false) {
					reorderAnswer(json, games)
				}
			})
		})
	},
} satisfies InjectedTable
