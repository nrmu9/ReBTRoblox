// Pairs rather than an object because objects order integer keys by size instead of insertion.

export type RecentEntries<V> = Array<[id: string, value: V]>

/** Also reads the older object form, whose order is lost. */
export const readRecent = <V>(stored: unknown, valid: (value: unknown) => value is V): Map<string, V> => {
	const pairs: unknown[] = Array.isArray(stored)
		? stored
		: stored && typeof stored === "object"
			? Object.entries(stored)
			: []
	const out = new Map<string, V>()

	for (const pair of pairs) {
		if (Array.isArray(pair) && pair.length === 2 && valid(pair[1])) {
			out.set(String(pair[0]), pair[1])
		}
	}

	return out
}

export const putRecent = <V>(
	map: Map<string, V>,
	entries: Iterable<[string, V]>,
	max: number,
): RecentEntries<V> => {
	for (const [id, value] of entries) {
		map.delete(id)
		map.set(id, value)
	}

	for (const id of map.keys()) {
		if (map.size <= max) {
			break
		}

		map.delete(id)
	}

	return [...map]
}
