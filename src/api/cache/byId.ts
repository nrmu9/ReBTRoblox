import type { Ask, Batcher } from "@/api/cache/batcher"

/** The common shape of a service keyed by Roblox id. */
export interface ByIdService<V> {
	get(id: number, ask?: Ask): Promise<V | null>
	/** Every one found, by id. */
	getMany(ids: readonly number[], ask?: Ask): Promise<Map<number, V>>
	/** Every one found, in the order asked. */
	list(ids: readonly number[], ask?: Ask): Promise<V[]>
	peek(id: number): V | undefined
	/** Keeps answers got some other way. */
	remember(values: readonly V[]): void
	forget(id?: number): void
}

export const byIdService = <V>(batcher: Batcher<number, V>, idOf: (value: V) => number): ByIdService<V> => {
	const getMany = async (ids: readonly number[], ask?: Ask) => {
		const found = await batcher.getMany([...new Set(ids)], ask)
		return new Map([...found].map(([key, value]) => [Number(key), value]))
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
