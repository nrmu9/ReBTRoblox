// Accurate Continue: the order of Home's Continue row by when you last played
// each game. Roblox's own row is ordered by its recommendations, while the
// search page's Recently Visited list is ordered by your last visit, so that
// list sets the order. Shared by the page script that reorders Roblox's
// answer and the content script that reorders the row once it is drawn.

/** The Continue row's topic on Home, the same in every language. */
export const CONTINUE_TOPIC_ID = 100000003

/** Where the search page gets its Recently Visited list, newest visit first. */
export const recentlyVisitedUrl = (sessionId: string): string =>
	`https://apis.roblox.com/search-landing-page-api/v1?sessionId=${encodeURIComponent(sessionId)}`

/** The search page's id for its Recently Visited list. */
const RECENTLY_VISITED = "RecentlyVisited"

/** More than Roblox ever lists, so a strange answer stays small. */
const MOST_GAMES = 100

/** A game from the Recently Visited list, with what a game card shows. */
export interface RecentGame {
	universeId: number
	rootPlaceId: number
	name: string
	playerCount: number
	totalUpVotes: number
	totalDownVotes: number
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const count = (value: unknown) =>
	Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0

/** The games in a list, checked, or null when it isn't a list. Bad entries are left out. */
export const parseRecentGames = (list: unknown): RecentGame[] | null => {
	if (!Array.isArray(list)) {
		return null
	}

	const games: RecentGame[] = []

	for (const game of list.slice(0, MOST_GAMES)) {
		if (!game || typeof game !== "object") {
			continue
		}

		const { universeId, rootPlaceId, name } = game as Record<string, unknown>

		if (isId(universeId) && isId(rootPlaceId) && typeof name === "string") {
			games.push({
				universeId,
				rootPlaceId,
				name: name.slice(0, 200),
				playerCount: count((game as Record<string, unknown>).playerCount),
				totalUpVotes: count((game as Record<string, unknown>).totalUpVotes),
				totalDownVotes: count((game as Record<string, unknown>).totalDownVotes),
			})
		}
	}

	return games
}

/** The Recently Visited games in the search page's answer, or null if it has no such list. */
export const recentGamesOf = (json: unknown): RecentGame[] | null => {
	const sorts = (json as { sorts?: unknown } | null)?.sorts

	if (!Array.isArray(sorts)) {
		return null
	}

	const sort = sorts.find((entry) => entry?.sortId === RECENTLY_VISITED)
	return sort ? parseRecentGames(sort.games) : null
}

/**
 * `items` in the order of `recent`, then those it doesn't list, as they were.
 * A recent id with no item gets one from `make`, at most `maxNew` of them.
 */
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

/** A vote share as Roblox's cards show it, "90%", or "--" with no votes. */
export const votePercent = (up: number, down: number): string =>
	up + down > 0 ? `${Math.round((up / (up + down)) * 100)}%` : "--"

/** A count as Roblox's cards show it: 950, 9.4K, 1.2M. */
export const shortCount = (value: number): string =>
	new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
