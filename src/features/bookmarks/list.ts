// Stored in settings as [universeId, rootPlaceId, name] triples so they sync, newest first.

import { field, isId, isRecord } from "@/api/check"
import { CONTINUE_TOPIC_ID } from "@/features/home/continueOrder"

export interface Bookmark {
	universeId: number
	rootPlaceId: number
	name: string
}

/** Settings sync holds about 90 KB in all, so the list stays well under that. */
export const MOST_BOOKMARKS = 200

const NAME_LENGTH = 80

/** Not a Roblox topic: Roblox's own ids are 100000000 and up in steps, this sits far from them. */
export const BOOKMARKS_TOPIC_ID = 1_970_000_001

export const BOOKMARKS_TITLE = "Bookmarks"

export const parseBookmarks = (value: unknown): Bookmark[] => {
	let list: unknown

	try {
		list = JSON.parse(typeof value === "string" && value ? value : "[]")
	} catch {
		return []
	}

	if (!Array.isArray(list)) {
		return []
	}

	const seen = new Set<number>()
	const bookmarks: Bookmark[] = []

	for (const entry of list.slice(0, MOST_BOOKMARKS)) {
		if (!Array.isArray(entry)) {
			continue
		}

		const [universeId, rootPlaceId, name] = entry as unknown[]

		if (isId(universeId) && isId(rootPlaceId) && !seen.has(universeId)) {
			seen.add(universeId)
			bookmarks.push({
				universeId,
				rootPlaceId,
				name: typeof name === "string" ? name.slice(0, NAME_LENGTH) : "",
			})
		}
	}

	return bookmarks
}

export const serializeBookmarks = (list: readonly Bookmark[]): string =>
	list.length
		? JSON.stringify(
				list
					.slice(0, MOST_BOOKMARKS)
					.map((game) => [game.universeId, game.rootPlaceId, game.name.slice(0, NAME_LENGTH)]),
			)
		: ""

/** Adds to the front, or takes it out if it is there. */
export const toggleBookmark = (list: readonly Bookmark[], game: Bookmark): Bookmark[] =>
	list.some((entry) => entry.universeId === game.universeId)
		? list.filter((entry) => entry.universeId !== game.universeId)
		: [game, ...list].slice(0, MOST_BOOKMARKS)

export interface GameStats {
	name?: string
	playerCount: number
	totalUpVotes: number
	totalDownVotes: number
}

/** The object at key, made when the key is empty, as `record[key] ??= {}` would. */
const recordAt = (record: Record<string, unknown>, key: string): Record<string, unknown> => {
	const value = record[key]

	if (isRecord(value)) {
		return value
	}

	const made: Record<string, unknown> = {}
	record[key] ??= made
	return made
}

/** The row as Roblox's Home answer lists one, games described like Roblox describes them. */
export const addBookmarkRow = (
	json: unknown,
	bookmarks: readonly Bookmark[],
	stats: ReadonlyMap<number, GameStats>,
): boolean => {
	const sorts: unknown = field(json, "sorts")

	if (!bookmarks.length || !isRecord(json) || !Array.isArray(sorts)) {
		return false
	}

	if (sorts.some((sort) => field(sort, "topicId") === BOOKMARKS_TOPIC_ID)) {
		return false
	}

	const metadata = recordAt(json, "contentMetadata")
	const known = recordAt(metadata, "Game")

	for (const game of bookmarks) {
		if (known[game.universeId]) {
			continue
		}

		const fresh = stats.get(game.universeId)

		known[game.universeId] = {
			universeId: game.universeId,
			rootPlaceId: game.rootPlaceId,
			name: fresh?.name || game.name,
			description: null,
			playerCount: fresh?.playerCount ?? 0,
			totalUpVotes: fresh?.totalUpVotes ?? 0,
			totalDownVotes: fresh?.totalDownVotes ?? 0,
			primaryMediaAsset: {},
			minimumAge: 0,
			friendVisits: null,
			layoutDataBySort: {},
		}
	}

	const sort = {
		topic: BOOKMARKS_TITLE,
		topicId: BOOKMARKS_TOPIC_ID,
		treatmentType: "Carousel",
		nextPageTokenForTopic: null,
		numberOfRows: 1,
		topicLayoutData: { hideSeeAll: "true", linkPath: "" },
		analyticsData: {},
		subId: "",
		recommendationList: bookmarks.map((game) => ({
			contentType: "Game",
			contentId: game.universeId,
			contentStringId: "",
			contentMetadata: {},
			analyticsData: {},
		})),
	}

	const after = sorts.findIndex((entry) => field(entry, "topicId") === CONTINUE_TOPIC_ID)
	// Without Continue, after the first row, which is Friends or the top grid.
	sorts.splice(after === -1 ? Math.min(1, sorts.length) : after + 1, 0, sort)

	return true
}
