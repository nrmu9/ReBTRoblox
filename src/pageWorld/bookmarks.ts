import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR } from "@/pageWorld/hooks"
import { settings } from "@/pageWorld/state"
import { parseBookmarkLists } from "@/features/bookmarks/list"
import { addBookmarkRows, type GameStats } from "@/features/bookmarks/homeSorts"
import { BATCH, chunks } from "@/api/batches"
import { fields } from "@/pageWorld/types"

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

const getData = (url: string): Promise<Record<string, unknown>[]> =>
	fetch(url, { credentials: "include" })
		.then((res): Promise<unknown> | null => (res.ok ? res.json() : null))
		.then((json) => {
			const data = fields(json)?.["data"]
			return Array.isArray(data) ? data.map((item) => fields(item) ?? {}) : []
		})
		.catch(() => [])

const fetchStats = async (universeIds: number[]): Promise<Map<number, GameStats>> => {
	const stats = new Map<number, GameStats>()

	for (const batch of chunks(universeIds, BATCH.games)) {
		const ids = batch.join(",")
		const [games, votes] = await Promise.all([
			getData(`https://games.roblox.com/v1/games?universeIds=${ids}`),
			getData(`https://games.roblox.com/v1/games/votes?universeIds=${ids}`),
		])
		const votesById = new Map(votes.map((vote) => [vote["id"], vote]))

		for (const game of games) {
			const id = game["id"]
			const vote = votesById.get(id)

			if (typeof id === "number" && Number.isSafeInteger(id)) {
				const name = game["name"]

				stats.set(id, {
					...(typeof name === "string" ? { name } : {}),
					playerCount: count(game["playing"]),
					totalUpVotes: count(vote?.["upVotes"]),
					totalDownVotes: count(vote?.["downVotes"]),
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

		const lists = parseBookmarkLists(settings.general?.bookmarkedGames)
		const universeIds = [...new Set(lists.flatMap((list) => list.games.map((game) => game.universeId)))]

		if (!universeIds.length) {
			return
		}

		let stats = readStats()

		void fetchStats(universeIds).then((fresh) => {
			if (fresh.size) {
				stats = fresh

				try {
					localStorage.setItem(STATS_KEY, JSON.stringify(Object.fromEntries(fresh)))
				} catch {}
			}
		})

		hijackXHR((request) => {
			if (request.method !== "POST" || !OMNI_RECOMMENDATION.test(request.url)) {
				return
			}

			// First, so the Home rows list and the row order see them as Roblox's own rows.
			request.onResponse.unshift((json) => {
				if (settings.general?.bookmarks !== false && fields(json)?.["pageType"] === "Home") {
					addBookmarkRows(json, parseBookmarkLists(settings.general?.bookmarkedGames), stats)
				}
			})
		})
	},
} satisfies InjectedTable
