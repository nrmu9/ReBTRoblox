import { isCount, isId, isRecord } from "@/api/check"

// Roblox orders Continue by recommendation. Recently Visited is ordered by last visit.

/** The Continue row's topic id on Home. It's the same in every language. */
export const CONTINUE_TOPIC_ID = 100000003

/** Where the search page gets its Recently Visited list, newest first. */
export const recentlyVisitedUrl = (sessionId: string): string =>
	`https://apis.roblox.com/search-landing-page-api/v1?sessionId=${encodeURIComponent(sessionId)}`

const RECENTLY_VISITED = "RecentlyVisited"

/** More than Roblox ever lists. Caps an unexpected answer. */
const MOST_GAMES = 100

export interface RecentGame {
	universeId: number
	rootPlaceId: number
	name: string
	playerCount: number
	totalUpVotes: number
	totalDownVotes: number
}

const count = (value: unknown) => (isCount(value) ? value : 0)

export const parseRecentGames = (list: unknown): RecentGame[] | null => {
	if (!Array.isArray(list)) {
		return null
	}

	const games: RecentGame[] = []

	for (const game of list.slice(0, MOST_GAMES)) {
		if (!isRecord(game)) {
			continue
		}

		const { universeId, rootPlaceId, name } = game

		if (isId(universeId) && isId(rootPlaceId) && typeof name === "string") {
			games.push({
				universeId,
				rootPlaceId,
				name: name.slice(0, 200),
				playerCount: count(game["playerCount"]),
				totalUpVotes: count(game["totalUpVotes"]),
				totalDownVotes: count(game["totalDownVotes"]),
			})
		}
	}

	return games
}

export const recentGamesOf = (json: unknown): RecentGame[] | null => {
	const sorts = (json as { sorts?: unknown } | null)?.sorts

	if (!Array.isArray(sorts)) {
		return null
	}

	const sort = sorts.find((entry) => entry?.sortId === RECENTLY_VISITED)
	return sort ? parseRecentGames(sort.games) : null
}

/** Unlisted items keep their order at the end. At most `maxNew` missing ones come from `make`. */
export const orderByRecent = <T>(
	items: readonly T[],
	idOf: (item: T) => number | null,
	recent: readonly number[],
	make: (id: number) => T | null,
	maxNew = Infinity,
): T[] => {
	const byId = new Map<number, T>()

	for (const item of items) {
		const id = idOf(item)

		if (id !== null && !byId.has(id)) {
			byId.set(id, item)
		}
	}

	const ordered: T[] = []
	const placed = new Set<T>()
	let made = 0

	for (const id of new Set(recent)) {
		let item = byId.get(id)

		if (!item && made < maxNew) {
			item = make(id) ?? undefined
			made += item ? 1 : 0
		}

		if (item && !placed.has(item)) {
			ordered.push(item)
			placed.add(item)
		}
	}

	return [...ordered, ...items.filter((item) => !placed.has(item))]
}

/** Matches Roblox's cards, which show "--" with no votes. */
export const votePercent = (up: number, down: number): string =>
	up + down > 0 ? `${Math.round((up / (up + down)) * 100)}%` : "--"

export const shortCount = (value: number): string =>
	new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
