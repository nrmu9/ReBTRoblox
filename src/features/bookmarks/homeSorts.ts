import { field, isRecord } from "@/api/check"
import type { BookmarkList } from "@/features/bookmarks/list"
import { topicIdOf } from "@/features/bookmarks/rowKeys"
import { CONTINUE_TOPIC_ID } from "@/features/home/continueOrder"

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

/**
 * Adds a row to Roblox's Home answer for each list with games, in Roblox's own shape. The rows go
 * together in list order right after Continue. True if any was added.
 */
export const addBookmarkRows = (
	json: unknown,
	lists: readonly BookmarkList[],
	stats: ReadonlyMap<number, GameStats>,
): boolean => {
	const sorts: unknown = field(json, "sorts")

	if (!isRecord(json) || !Array.isArray(sorts)) {
		return false
	}

	const present = new Set(sorts.map((sort) => field(sort, "topicId")))
	const shown = lists.filter((list) => list.games.length && !present.has(topicIdOf(list.id)))

	if (!shown.length) {
		return false
	}

	const metadata = recordAt(json, "contentMetadata")
	const known = recordAt(metadata, "Game")

	for (const game of shown.flatMap((list) => list.games)) {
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

	const rows = shown.map((list) => ({
		topic: list.name,
		topicId: topicIdOf(list.id),
		treatmentType: "Carousel",
		nextPageTokenForTopic: null,
		numberOfRows: 1,
		topicLayoutData: { hideSeeAll: "true", linkPath: "" },
		analyticsData: {},
		subId: "",
		recommendationList: list.games.map((game) => ({
			contentType: "Game",
			contentId: game.universeId,
			contentStringId: "",
			contentMetadata: {},
			analyticsData: {},
		})),
	}))

	const after = sorts.findIndex((entry) => field(entry, "topicId") === CONTINUE_TOPIC_ID)
	// Without Continue they go after the first row, which is Friends or the top grid.
	sorts.splice(after === -1 ? Math.min(1, sorts.length) : after + 1, 0, ...rows)

	return true
}
