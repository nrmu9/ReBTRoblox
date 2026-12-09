import type { InjectedTable } from "@/pageWorld/functions"
import { gameFilter } from "@/pageWorld/home"
import { hijackXHR, type PageRequest } from "@/pageWorld/hooks"
import { answerChanged } from "@/pageWorld/shape"
import { contentScript } from "@/pageWorld/messaging"
import { settings } from "@/pageWorld/state"
import { fields } from "@/pageWorld/types"
import {
	orderByRecent,
	recentGamesOf,
	recentlyVisitedUrl,
	type RecentGame,
} from "@/features/home/continueOrder"
import { HomeTopic } from "@/api/enums"

// If the list arrives after Roblox draws the row, the content script reorders it.

// Home, also under a language prefix such as /de/home.
export const HOME_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?home\/?$/i

const WAIT_FOR_LIST = 1500

export const OMNI_RECOMMENDATION = /^https:\/\/apis\.roblox\.com\/discovery-api\/omni-recommendation$/i

/** A Continue entry for a game Roblox left out of its row, built like Roblox's. */
const entryFor = (universeId: number) => ({
	contentType: "Game",
	contentId: universeId,
	contentStringId: "",
	contentMetadata: {},
	analyticsData: {},
})

/** Roblox's omni-recommendation answer, which this edits in place. */
const reorderAnswer = (json: unknown, games: RecentGame[], request: PageRequest) => {
	const answer = fields(json)
	const sorts = answer?.["sorts"]
	const sort = Array.isArray(sorts)
		? fields(sorts.find((entry) => fields(entry)?.["topicId"] === HomeTopic.Continue))
		: null

	// Without games played there is no Continue row.
	if (!answer || !sort) {
		return
	}

	const list = sort["recommendationList"]
	const metadata = Array.isArray(list) ? fields((answer["contentMetadata"] ??= {})) : undefined
	const known = metadata && fields((metadata["Game"] ??= {}))

	if (!Array.isArray(list) || !known) {
		answerChanged(request, "accurateContinue", "Continue row")
		return
	}
	const keep = gameFilter()
	const byId = new Map(games.map((game) => [game.universeId, game]))

	sort["recommendationList"] = orderByRecent<unknown>(
		list,
		(item) => {
			const entry = fields(item)
			return entry?.["contentType"] === "Game" ? Number(entry["contentId"]) : null
		},
		games.map((game) => game.universeId),
		(universeId) => {
			const game = byId.get(universeId)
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

		const loaded = fetch(recentlyVisitedUrl(crypto.randomUUID()), { credentials: "include" })
			.then((res): Promise<unknown> | null => (res.ok ? res.json() : null))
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

		hijackXHR((request) => {
			if (request.method !== "POST" || !OMNI_RECOMMENDATION.test(request.url)) {
				return
			}

			request.onResponse.push((json) => {
				// Read per answer, so turning it off applies on the next load.
				if (settings.home?.accurateContinue === false) {
					return undefined
				}

				if (games || !request.canWait) {
					if (games) {
						reorderAnswer(json, games, request)
					}
					return undefined
				}

				// Roblox's answer came first. With fetch, the page's read can wait a moment for ours.
				const timeout = new Promise((resolve) => setTimeout(resolve, WAIT_FOR_LIST))

				return Promise.race([loaded, timeout]).then(() => {
					if (games) {
						reorderAnswer(json, games, request)
					}
				})
			})
		})
	},
} satisfies InjectedTable
