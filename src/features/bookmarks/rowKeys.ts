import { CONTINUE_TOPIC_ID } from "@/features/home/continueOrder"

/** Not a Roblox topic: Roblox's own ids are 100000000 and up in steps, these sit far from them. */
export const BOOKMARKS_TOPIC_ID = 1_970_000_001

/** Keeps list ids, and so their topics, in a block of their own. */
export const MOST_LIST_ID = 999

export const isListId = (value: unknown): value is number =>
	Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= MOST_LIST_ID

/** By the list's id, so a renamed list keeps its place and hidden state; the first list keeps the old row's. */
export const topicIdOf = (listId: number): number => BOOKMARKS_TOPIC_ID + listId - 1

export const listIdOfTopic = (topicId: unknown): number | null => {
	const id = typeof topicId === "number" ? topicId - BOOKMARKS_TOPIC_ID + 1 : NaN
	return isListId(id) ? id : null
}

/** The key Home rows are hidden and ordered by, as for Roblox's rows. */
export const rowKeyOf = (listId: number): string => String(topicIdOf(listId))

export const listIdOfRowKey = (key: string): number | null =>
	/^\d+$/.test(key) ? listIdOfTopic(Number(key)) : null

export interface KnownRow {
	title: string
	subtitle: unknown
}

/**
 * Home's rows as last seen, with each list's current name. Lists deleted or emptied since are left
 * out, and lists Home hasn't shown yet go after the other bookmark rows, or Continue, as on Home.
 */
export const withBookmarkRows = (
	rows: readonly [string, KnownRow][],
	lists: readonly { id: number; name: string; games: readonly unknown[] }[],
): [string, KnownRow][] => {
	const shown = new Map(lists.filter((list) => list.games.length).map((list) => [list.id, list]))
	const seen = new Set<number>()
	const out: [string, KnownRow][] = []
	let insertAt = -1

	for (const [key, row] of rows) {
		const listId = listIdOfRowKey(key)

		if (listId === null) {
			out.push([key, row])
			continue
		}

		const list = shown.get(listId)

		if (list) {
			seen.add(listId)
			out.push([key, { title: list.name, subtitle: null }])
			insertAt = out.length
		}
	}

	const unseen = [...shown.values()]
		.filter((list) => !seen.has(list.id))
		.map((list): [string, KnownRow] => [rowKeyOf(list.id), { title: list.name, subtitle: null }])

	if (insertAt === -1) {
		const continueAt = out.findIndex(([key]) => key === String(CONTINUE_TOPIC_ID))
		insertAt = continueAt === -1 ? out.length : continueAt + 1
	}

	out.splice(insertAt, 0, ...unseen)
	return out
}
