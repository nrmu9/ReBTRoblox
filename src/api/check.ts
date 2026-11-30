import { isId, isRecord } from "@/platform/pageInput"

// Light checks for Roblox's JSON: the shape the code relies on, nothing more.

export { isId, isRecord }

/** The array at `key`, each item read by `read` and dropped if it fails; null if there's no array. */
export const listOf = <T>(json: unknown, key: string, read: (item: unknown) => T | null): T[] | null => {
	const list = isRecord(json) ? json[key] : null

	if (!Array.isArray(list)) {
		return null
	}

	const out: T[] = []

	for (const item of list) {
		const value = read(item)

		if (value !== null) {
			out.push(value)
		}
	}

	return out
}

/** For an answer that is itself the array. */
export const arrayOf = <T>(json: unknown, read: (item: unknown) => T | null): T[] | null =>
	Array.isArray(json) ? listOf({ list: json }, "list", read) : null

export const str = (value: unknown): string | null => (typeof value === "string" ? value : null)

export const num = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null

export const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null)

/** Keeps the record as Roblox sent it, once it has the fields the code needs. */
export const recordWith = <K extends string>(
	json: unknown,
	...keys: K[]
): (Record<K, unknown> & Record<string, unknown>) | null =>
	isRecord(json) && keys.every((key) => key in json) ? (json as Record<K, unknown>) : null

/** A count answer: `{ count: n }`. */
export const readCount = (json: unknown): number | null =>
	isRecord(json) && Number.isSafeInteger(json["count"]) ? (json["count"] as number) : null

/** Roblox's record as sent, once its id at `key` is valid; features read the other fields. */
export type WithId<K extends string = "id"> = Record<string, unknown> & { [P in K]: number }

export const withId =
	<K extends string = "id">(key: K = "id" as K) =>
	(item: unknown): WithId<K> | null =>
		isRecord(item) && isId(item[key]) ? (item as WithId<K>) : null

export const asRecord = (json: unknown): Record<string, unknown> | null => (isRecord(json) ? json : null)

/** The record, once each of `keys` holds an array. */
export const recordWithLists = <K extends string>(
	json: unknown,
	...keys: K[]
): (Record<K, unknown[]> & Record<string, unknown>) | null =>
	isRecord(json) && keys.every((key) => Array.isArray(json[key]))
		? (json as Record<K, unknown[]> & Record<string, unknown>)
		: null

/** Cursor pages: the items and the next cursor ("" at the end). */
export interface Page<T> {
	items: T[]
	next: string
}

export const readPage = <T>(
	json: unknown,
	read: (item: unknown) => T | null,
	{ items = "data", next = "nextPageCursor" } = {},
): Page<T> | null => {
	const list = listOf(json, items, read)
	return list && isRecord(json) ? { items: list, next: str(json[next]) ?? "" } : null
}

export const readIdItem = (item: unknown): number | null =>
	isRecord(item) && isId(item["id"]) ? item["id"] : null

/** json.a.b.c, or undefined as soon as a step isn't an object: what `json?.a?.b?.c` read from `any`. */
export const field = (json: unknown, ...path: string[]): unknown => {
	let value = json

	for (const key of path) {
		if (!isRecord(value)) {
			return undefined
		}

		value = value[key]
	}

	return value
}
