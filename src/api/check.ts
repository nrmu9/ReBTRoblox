import { isCount, isId, isInt, isRecord } from "@/platform/pageInput"

// Light checks for Roblox's JSON. They only verify the shape the code relies on.

export { isCount, isId, isInt, isRecord }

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

export const arrayOf = <T>(json: unknown, read: (item: unknown) => T | null): T[] | null =>
	Array.isArray(json) ? listOf({ list: json }, "list", read) : null

export const str = (value: unknown): string | null => (typeof value === "string" ? value : null)

export const num = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null

export const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null)

export const readCount = (json: unknown): number | null =>
	isRecord(json) && isInt(json["count"]) ? json["count"] : null

/** Roblox's record as sent. Only the id is checked. */
export type WithId<K extends string = "id"> = Record<string, unknown> & { [P in K]: number }

export const withId =
	<K extends string = "id">(key: K = "id" as K) =>
	(item: unknown): WithId<K> | null =>
		isRecord(item) && isId(item[key]) ? (item as WithId<K>) : null

export const asRecord = (json: unknown): Record<string, unknown> | null => (isRecord(json) ? json : null)

export const recordWithLists = <K extends string>(
	json: unknown,
	...keys: K[]
): (Record<K, unknown[]> & Record<string, unknown>) | null =>
	isRecord(json) && keys.every((key) => Array.isArray(json[key]))
		? (json as Record<K, unknown[]> & Record<string, unknown>)
		: null

/** `next` is "" on the last page. */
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

/** `json?.a?.b?.c` for unknown JSON. */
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
