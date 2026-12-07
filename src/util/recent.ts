// Small capped caches kept in storage as [id, value] pairs, oldest first: an object would list
// integer keys by size rather than by when they were added, so trimming it keeps the highest ids.

export type RecentEntries<V> = Array<[id: string, value: V]>

/** The stored pairs, or an older object form (whose order is lost), as a map oldest first. */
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

/** Sets the value as the newest, dropping the oldest past `max`; returns the pairs to store. */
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
