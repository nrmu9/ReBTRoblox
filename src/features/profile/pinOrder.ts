const idOf = (item: unknown) => Number((item as { id?: unknown } | null)?.id)

/** Pinned friends first, in the order they were pinned; everyone else keeps Roblox's order. */
export const pinFirst = <T>(items: readonly T[], pinned: readonly number[]): T[] => {
	const rank = new Map(pinned.map((id, index) => [id, index]))
	const first = items.filter((item) => rank.has(idOf(item)))
	const rest = items.filter((item) => !rank.has(idOf(item)))

	first.sort((a, b) => (rank.get(idOf(a)) ?? 0) - (rank.get(idOf(b)) ?? 0))
	return [...first, ...rest]
}

export const parsePinned = (text: unknown): number[] => {
	try {
		const ids: unknown = JSON.parse(typeof text === "string" && text ? text : "[]")
		return Array.isArray(ids) ? [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))] : []
	} catch {
		return []
	}
}
