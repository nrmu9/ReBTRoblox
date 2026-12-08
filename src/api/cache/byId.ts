import type { Ask, Batcher } from "@/api/cache/batcher"

export interface ByIdService<V, K extends number = number> {
	get(id: K, ask?: Ask): Promise<V | null>
	getMany(ids: readonly K[], ask?: Ask): Promise<Map<K, V>>
	list(ids: readonly K[], ask?: Ask): Promise<V[]>
	peek(id: K): V | undefined
	remember(values: readonly V[]): void
	forget(id?: K): void
}

/** The batcher must key by String(id). */
export const byIdService = <V, K extends number = number>(
	batcher: Batcher<K, V>,
	idOf: (value: V) => K,
): ByIdService<V, K> => {
	const getMany = async (ids: readonly K[], ask?: Ask) => {
		const unique = [...new Set(ids)]
		const found = await batcher.getMany(unique, ask)
		const out = new Map<K, V>()

		for (const id of unique) {
			const value = found.get(String(id))

			if (value !== undefined) {
				out.set(id, value)
			}
		}

		return out
	}

	return {
		get: (id, ask) => batcher.get(id, ask),
		getMany,
		list: async (ids, ask) => {
			const found = await getMany(ids, ask)
			return [...new Set(ids)].flatMap((id) => found.get(id) ?? [])
		},
		peek: (id) => batcher.peek(id),
		remember: (values) => values.forEach((value) => batcher.set(idOf(value), value)),
		forget: (id) => batcher.forget(id),
	}
}

export const mapBy = <V>(values: readonly V[] | null | undefined, idOf: (value: V) => number) =>
	new Map((values ?? []).map((value) => [String(idOf(value)), value]))
