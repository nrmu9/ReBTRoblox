import { readIdList } from "@/platform/settings/json"

const idOf = (item: unknown) => Number((item as { id?: unknown } | null)?.id)

/** Pinned friends first, in the order they were pinned; everyone else keeps Roblox's order. */
export const pinFirst = <T>(items: readonly T[], pinned: readonly number[]): T[] => {
	const rank = new Map(pinned.map((id, index) => [id, index]))
	const first = items.filter((item) => rank.has(idOf(item)))
	const rest = items.filter((item) => !rank.has(idOf(item)))

	first.sort((a, b) => (rank.get(idOf(a)) ?? 0) - (rank.get(idOf(b)) ?? 0))
	return [...first, ...rest]
}

/** The ids in the order they were pinned, each once. */
export const readPinned = (data: unknown): readonly number[] | null => {
	const ids = readIdList(data)
	return ids && [...new Set(ids)]
}
