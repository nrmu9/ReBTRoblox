import type { InjectedTable } from "@/entries/inject/functions"
import { hijackXHR } from "@/entries/inject/hooks"
import { settings } from "@/entries/inject/state"
import { addBookmarkRow, parseBookmarks, type GameStats } from "@/feat/bookmarks/list"
import { BATCH, chunks } from "@/rbx/requests"

const HOME_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?home\/?$/i

const OMNI_RECOMMENDATION = /^https:\/\/apis\.roblox\.com\/discovery-api\/omni-recommendation$/i

// Last known counts, for when Roblox's answer comes in before ours.
const STATS_KEY = "ReBTRoblox:bookmarkStats"

const readStats = (): Map<number, GameStats> => {
	try {
		const saved = JSON.parse(localStorage.getItem(STATS_KEY) || "{}")
		return new Map(Object.entries(saved).map(([id, stats]) => [Number(id), stats as GameStats]))
	} catch {
		return new Map()
	}
}

const count = (value: unknown) =>
	Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0

const getData = (url: string): Promise<any[]> =>
	fetch(url, { credentials: "include" })
		.then((res) => (res.ok ? res.json() : null))
		.then((json) => (Array.isArray(json?.data) ? json.data : []))
		.catch(() => [])

const fetchStats = async (universeIds: number[]): Promise<Map<number, GameStats>> => {
	const stats = new Map<number, GameStats>()

	for (const batch of chunks(universeIds, BATCH.games)) {
		const ids = batch.join(",")
		const [games, votes] = await Promise.all([
			getData(`https://games.roblox.com/v1/games?universeIds=${ids}`),
			getData(`https://games.roblox.com/v1/games/votes?universeIds=${ids}`),
		])
		const votesById = new Map(votes.map((vote) => [vote?.id, vote]))

		for (const game of games) {
			const vote = votesById.get(game?.id)

			if (Number.isSafeInteger(game?.id)) {
				stats.set(game.id, {
					name: typeof game.name === "string" ? game.name : undefined,
					playerCount: count(game.playing),
					totalUpVotes: count(vote?.upVotes),
					totalDownVotes: count(vote?.downVotes),
				})
			}
		}
	}

	return stats
}

export const bookmarksFunctions = {
	bookmarksRow: () => {
		if (!HOME_PATH.test(location.pathname)) {
			return
		}

		const bookmarks = parseBookmarks(settings.general?.bookmarkedGames)

		if (!bookmarks.length) {
			return
		}

		let stats = readStats()

		void fetchStats(bookmarks.map((game) => game.universeId)).then((fresh) => {
			if (fresh.size) {
				stats = fresh

				try {
					localStorage.setItem(STATS_KEY, JSON.stringify(Object.fromEntries(fresh)))
				} catch {}
			}
		})

		hijackXHR((request: any) => {
			if (request.method !== "POST" || !OMNI_RECOMMENDATION.test(request.url)) {
				return
			}

			// First, so the Home rows list and the row order see it as one of Roblox's rows.
			request.onResponse.unshift((json: any) => {
				if (settings.general?.bookmarks !== false && json?.pageType === "Home") {
					addBookmarkRow(json, parseBookmarks(settings.general?.bookmarkedGames), stats)
				}
			})
		})
	},
} satisfies InjectedTable
