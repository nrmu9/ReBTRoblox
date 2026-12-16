import type { Reader } from "@/platform/pageLocalValues"
import type { DbDef, KeyPath, StoreDefs } from "@/platform/dbDef"
import { SECOND } from "@/util/time"
import { readUnknown } from "@/util/unknown"

// IndexedDB by store. Each database is declared once with its stores and indexes, and opening it
// creates whichever are missing. What comes back is unknown until its store's reader has read it.

type Query = IDBValidKey | IDBKeyRange | null | undefined

type ValueOf<D> = D extends { read: Reader<infer V> } ? V : never
type IndexOf<D> = D extends { indexes: infer I } ? keyof I & string : never

/** A store or one of its indexes. Values that don't read are skipped. */
export interface Source<V> {
	get(query: IDBValidKey | IDBKeyRange): Promise<V | undefined>
	getAll(query?: Query, count?: number): Promise<V[]>
	/** As stored, unread, for backups and for writing a record back with nothing lost. */
	getStored(query: IDBValidKey | IDBKeyRange): Promise<unknown>
	getAllStored(query?: Query, count?: number): Promise<unknown[]>
	/** Primary keys, in the source's order. */
	getAllKeys(query?: Query, count?: number): Promise<IDBValidKey[]>
	/** Primary keys with their values, in the source's order. */
	entries(query?: Query): Promise<Array<[IDBValidKey, V]>>
	count(query?: Query): Promise<number>
	first(query?: Query, direction?: IDBCursorDirection): Promise<V | undefined>
	/** Steps through while `visit` returns true. Null for a value that doesn't read. */
	each(
		query: Query,
		direction: IDBCursorDirection,
		visit: (value: V | null, cursor: IDBCursor) => boolean,
	): Promise<void>
	/** Deletes up to `limit` records in range and gives how many it found. */
	deleteSome(query: Query, limit: number): Promise<number>
}

export interface Store<V, I extends string> extends Source<V> {
	index(name: I): Source<V>
	put(value: V, key?: IDBValidKey): IDBRequest<IDBValidKey>
	/** A record as getStored gave it, or a backup's, which its reader has read. */
	putStored(value: Record<string, unknown>, key?: IDBValidKey): IDBRequest<IDBValidKey>
	add(value: V, key?: IDBValidKey): IDBRequest<IDBValidKey>
	delete(query: IDBValidKey | IDBKeyRange): IDBRequest<undefined>
	clear(): IDBRequest<undefined>
}

export type StoreOf<S extends StoreDefs, M extends keyof S> = Store<ValueOf<S[M]>, IndexOf<S[M]>>

export interface Transaction<S extends StoreDefs, N extends keyof S> {
	store<M extends N & string>(name: M): StoreOf<S, M>
	committed(): Promise<void>
}

export interface Database<S extends StoreDefs> {
	transaction<N extends keyof S & string>(
		names: N | readonly N[],
		mode?: IDBTransactionMode,
	): Transaction<S, N>
}

type Optional<T> = { [K in keyof T]?: Exclude<T[K], undefined> }

/**
 * For readers of stored records: the optional fields `tests` names, absent ones left out.
 * One present with the wrong type fails the whole record.
 */
export const optionals = <T>(
	json: Record<string, unknown>,
	tests: { [K in keyof T]-?: (value: unknown) => value is Exclude<T[K], undefined> },
): Optional<T> | null => {
	const out: Optional<T> = {}

	for (const key in tests) {
		const value = json[key]

		if (value === undefined) {
			continue
		}

		if (!tests[key](value)) {
			return null
		}

		out[key] = value
	}

	return out
}

/** A request's result, unread. */
export const request = <T>(req: IDBRequest<T>): Promise<unknown> =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error)
	})

/** Typed by the request itself, for keys and counts. */
const settle = <T>(req: IDBRequest<T>): Promise<T> =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error)
	})

export const committed = (tx: IDBTransaction): Promise<void> =>
	new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve()
		tx.onerror = () => reject(tx.error)
		tx.onabort = () => reject(tx.error)
	})

/** Keys as ranges, with whole numbers in a row as one. A delete per record is over ten times slower. */
export const keySpans = (keys: readonly IDBValidKey[]): Array<[IDBValidKey, IDBValidKey]> => {
	const spans: Array<[IDBValidKey, IDBValidKey]> = []
	const numbers = keys.filter((key) => typeof key === "number").toSorted((a, b) => a - b)

	for (const key of numbers) {
		const last = spans.at(-1)

		if (last && Number.isInteger(key) && last[1] === key - 1) {
			last[1] = key
		} else {
			spans.push([key, key])
		}
	}

	for (const key of keys) {
		if (typeof key !== "number") {
			spans.push([key, key])
		}
	}

	return spans
}

const keyPathOf = (path: KeyPath): string | string[] => (typeof path === "string" ? path : [...path])

const upgrade = (db: IDBDatabase, tx: IDBTransaction, stores: StoreDefs) => {
	for (const [name, def] of Object.entries(stores)) {
		const store = db.objectStoreNames.contains(name)
			? tx.objectStore(name)
			: db.createObjectStore(name, {
					...(def.keyPath ? { keyPath: keyPathOf(def.keyPath) } : {}),
					...(def.autoIncrement ? { autoIncrement: true } : {}),
				})

		for (const [index, path] of Object.entries(def.indexes ?? {})) {
			if (!store.indexNames.contains(index)) {
				store.createIndex(index, keyPathOf(path))
			}
		}
	}
}

const sourceOf = <V>(raw: IDBObjectStore | IDBIndex, read: Reader<V>, copy: boolean): Source<V> => {
	// In a Firefox content script what the page's database gives back belongs to the page.
	const own = (value: unknown): unknown =>
		copy && value !== null && typeof value === "object" ? structuredClone(value) : value
	const one = (value: unknown): V | undefined =>
		value === undefined ? undefined : (read(own(value)) ?? undefined)
	const list = (value: unknown): unknown[] => {
		const copied = own(value)
		return Array.isArray(copied) ? copied : []
	}
	const keys = async (query: Query, count?: number): Promise<IDBValidKey[]> => {
		const found = await settle(raw.getAllKeys(query, count))
		return copy ? structuredClone(found) : found
	}

	return {
		get: async (query) => one(await request(raw.get(query))),

		getAll: async (query, count) =>
			list(await request(raw.getAll(query, count))).flatMap((value) => read(value) ?? []),

		getStored: async (query) => own(await request(raw.get(query))),

		getAllStored: async (query, count) => list(await request(raw.getAll(query, count))),

		getAllKeys: keys,

		entries: async (query) => {
			const [found, values] = await Promise.all([keys(query), request(raw.getAll(query))])
			const all = list(values)

			return found.flatMap((key, i): Array<[IDBValidKey, V]> => {
				const value = read(all[i])
				return value === null ? [] : [[key, value]]
			})
		},

		count: (query) => settle(raw.count(query ?? undefined)),

		first: async (query, direction) => {
			const cursor = await settle(raw.openCursor(query, direction))
			return cursor ? one(readUnknown(cursor, "value")) : undefined
		},

		each: (query, direction, visit) =>
			new Promise((resolve, reject) => {
				const req = raw.openCursor(query, direction)

				req.onerror = () => reject(req.error)
				req.onsuccess = () => {
					const cursor = req.result

					if (cursor && visit(one(readUnknown(cursor, "value")) ?? null, cursor)) {
						cursor.continue()
					} else {
						resolve()
					}
				}
			}),

		deleteSome: async (query, limit) => {
			const store = "objectStore" in raw ? raw.objectStore : raw
			const found = await settle(raw.getAllKeys(query, limit))

			for (const [from, to] of keySpans(found)) {
				store.delete(IDBKeyRange.bound(from, to))
			}

			return found.length
		},
	}
}

const wrap = <S extends StoreDefs>(db: IDBDatabase, def: DbDef<S>, copy: boolean): Database<S> => ({
	transaction: <N extends keyof S & string>(names: N | readonly N[], mode?: IDBTransactionMode) => {
		const tx = db.transaction(typeof names === "string" ? names : [...names], mode)

		return {
			store: <M extends N & string>(name: M) => {
				const raw = tx.objectStore(name)
				const read = def.stores[name]?.read as Reader<ValueOf<S[M]>>

				return {
					...sourceOf(raw, read, copy),
					index: (index: IndexOf<S[M]>) => sourceOf(raw.index(index), read, copy),
					put: (value: ValueOf<S[M]>, key?: IDBValidKey) => raw.put(value, key),
					putStored: (value: Record<string, unknown>, key?: IDBValidKey) => raw.put(value, key),
					add: (value: ValueOf<S[M]>, key?: IDBValidKey) => raw.add(value, key),
					delete: (query: IDBValidKey | IDBKeyRange) => raw.delete(query),
					clear: () => raw.clear(),
				}
			},
			committed: () => committed(tx),
		}
	},
})

const opened = new WeakMap<DbDef, Promise<Database<StoreDefs>>>()

/** For the background's own databases. A failed open is tried again next time. */
export const openDb = <S extends StoreDefs>(def: DbDef<S>): Promise<Database<S>> => {
	let promise = opened.get(def)

	if (!promise) {
		promise = new Promise((resolve, reject) => {
			const req = indexedDB.open(def.name, def.version)

			req.onupgradeneeded = () => req.transaction && upgrade(req.result, req.transaction, def.stores)
			req.onsuccess = () => resolve(wrap(req.result, def, false))
			req.onerror = () => {
				opened.delete(def)
				reject(req.error)
			}
		})

		opened.set(def, promise)
	}

	return promise as Promise<Database<S>>
}

const openedOnPage = new WeakMap<DbDef, Promise<Database<StoreDefs> | null>>()

/**
 * For a database of the page's own origin, which content scripts keep caches in.
 * Null if it can't be opened soon: loading never waits long on a cache.
 */
export const openPageDb = <S extends StoreDefs>(def: DbDef<S>): Promise<Database<S> | null> => {
	let promise = openedOnPage.get(def)

	if (!promise) {
		promise = new Promise((resolve) => {
			const giveUp = setTimeout(() => resolve(null), 2 * SECOND)
			const done = (db: Database<S> | null) => {
				clearTimeout(giveUp)
				resolve(db)
			}

			try {
				const req = indexedDB.open(def.name, def.version)

				req.onupgradeneeded = () =>
					req.transaction && upgrade(req.result, req.transaction, def.stores)
				req.onsuccess = () => {
					const db = req.result

					// A newer version in another tab waits on this one, so it steps aside.
					db.onversionchange = () => {
						db.close()
						openedOnPage.delete(def)
					}

					done(wrap(db, def, true))
				}
				req.onerror = () => done(null)
			} catch {
				done(null)
			}
		})

		openedOnPage.set(def, promise)
	}

	return promise as Promise<Database<S> | null>
}
