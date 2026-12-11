import { readIdList } from "@/platform/settings/json"
import { isRecord } from "@/platform/pageInput"

const idOf = (item: unknown) => Number(isRecord(item) ? item["id"] : undefined)

/** Pinned friends first in the order they were pinned. Everyone else keeps Roblox's order. */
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

/** Like pinFirst, with pinned friends the list lacks added as bare ids. */
export const withPins = (items: readonly unknown[], pinned: readonly number[]): unknown[] => {
	const listed = new Set(items.map(idOf))
	const added = pinned.filter((id) => !listed.has(id)).map((id) => ({ id }))
	return pinFirst([...added, ...items], pinned)
}
