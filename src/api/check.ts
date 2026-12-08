import { CreatorType } from "@/api/enums"
import { isCount, isId, isInt, isRecord } from "@/platform/pageInput"

// Light checks for Roblox's JSON. They only verify the shape the code relies on.

export { isCount, isId, isInt, isRecord }

type Typed<J> = J extends object
	? J extends readonly unknown[]
		? never
		: string extends keyof J
			? never
			: [keyof J] extends [never]
				? never
				: J
	: never

/**
 * Refuses a value whose keys are known, such as a shape reader's result. The reader dropped every field it
 * doesn't list, so reading one by key gives undefined. Read it by property instead.
 */
export type Raw<J> = [Typed<J>] extends [never]
	? unknown
	: { readonly "typed values are read by property, not by key": Typed<J> }

export const arrayOf = <T, J>(json: J & Raw<J>, read: (item: unknown) => T | null): T[] | null => {
	const list: unknown = json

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

export const listOf = <T, J>(
	json: J & Raw<J>,
	key: string,
	read: (item: unknown) => T | null,
): T[] | null => {
	const record: unknown = json
	return isRecord(record) ? arrayOf(record[key], read) : null
}

export const str = (value: unknown): string | null => (typeof value === "string" ? value : null)

export const num = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null

export const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null)

export const readCount = <J>(json: J & Raw<J>): number | null =>
	isRecord(json) && isInt(json["count"]) ? json["count"] : null

/** Roblox's record as sent. Only the id is checked. */
export type WithId<K extends string = "id"> = Record<string, unknown> & { [P in K]: number }

export const withId =
	<K extends string = "id">(key: K = "id" as K) =>
	(item: unknown): WithId<K> | null =>
		isRecord(item) && isId(item[key]) ? (item as WithId<K>) : null

export const asRecord = <J>(json: J & Raw<J>): Record<string, unknown> | null =>
	isRecord(json) ? json : null

/** `next` is "" on the last page. */
export interface Page<T> {
	items: T[]
	next: string
}

export const readPage = <T, J>(
	json: J & Raw<J>,
	read: (item: unknown) => T | null,
	{ items = "data", next = "nextPageCursor" } = {},
): Page<T> | null => {
	const record: unknown = json
	const list = listOf(record, items, read)
	return list && isRecord(record) ? { items: list, next: str(record[next]) ?? "" } : null
}

export const readIdItem = (item: unknown): number | null =>
	isRecord(item) && isId(item["id"]) ? item["id"] : null

/** Null means the value isn't what was asked for. */
export type Reader<T> = (value: unknown) => T | null

/** What a reader gives back. */
export type Read<R> = R extends Reader<infer T> ? T : never

export const asId: Reader<number> = (value) => (isId(value) ? value : null)

export const asInt: Reader<number> = (value) => (isInt(value) ? value : null)

export const asCount: Reader<number> = (value) => (isCount(value) ? value : null)

export const oneOf =
	<const T extends readonly string[]>(options: T): Reader<T[number]> =>
	(value) =>
		typeof value === "string" && options.includes(value) ? value : null

/** An ISO date as ms. */
export const isoTime: Reader<number> = (value) => {
	const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN
	return Number.isFinite(parsed) ? parsed : null
}

export const creatorType: Reader<CreatorType> = oneOf(Object.values(CreatorType))

/** Any value but null and undefined, for a field whose own parser reads it later. */
export const present: Reader<unknown> = (value) => value ?? null

/** An array's length, whatever its items. */
export const lengthOf: Reader<number> = (value) => (Array.isArray(value) ? value.length : null)

/** An id sent as a number or as a string of digits, as int64 fields often are. */
export const looseId: Reader<number> = (value) => {
	const id = typeof value === "string" && /^\d{1,20}$/.test(value) ? Number(value) : value
	return isId(id) ? id : null
}

/** A record keyed by name. Values the reader refuses are left out. */
export const dict =
	<T>(read: Reader<T>): Reader<Record<string, T>> =>
	(value) => {
		if (!isRecord(value)) {
			return null
		}

		const out: Record<string, T> = {}

		for (const [key, item] of Object.entries(value)) {
			const kept = read(item)

			if (kept !== null) {
				out[key] = kept
			}
		}

		return out
	}

/** An array whose items the reader refuses are left out. */
export const list =
	<T>(read: Reader<T>): Reader<T[]> =>
	(value) =>
		arrayOf(value, read)

const OPTIONAL = Symbol("optional")

interface Optional<T> {
	readonly [OPTIONAL]: true
	readonly read: Reader<T>
}

interface Fallback<T> {
	readonly [OPTIONAL]: false
	readonly read: Reader<T>
	readonly fallback: T
}

/** A field Roblox may leave out or send as null, or send in a shape the reader refuses. Without a fallback the key is left out. */
export function opt<T>(read: Reader<T>): Optional<T>
export function opt<T>(read: Reader<T>, fallback: T): Fallback<T>
export function opt<T, F>(read: Reader<T>, fallback: F): Fallback<T | F>
export function opt<T, F>(read: Reader<T>, ...fallback: [F?]): Optional<T> | Fallback<T | F> {
	return fallback.length
		? { [OPTIONAL]: false, read, fallback: fallback[0] as F }
		: { [OPTIONAL]: true, read }
}

type FieldSpec = Reader<unknown> | Optional<unknown> | Fallback<unknown>

type FieldOf<S> =
	S extends Optional<infer T> ? T : S extends Fallback<infer T> ? T : S extends Reader<infer T> ? T : never

type OptionalKeys<S> = { [K in keyof S]: S[K] extends Optional<unknown> ? K : never }[keyof S]

type Flat<T> = { [K in keyof T]: T[K] } & {}

export type ShapeOf<S extends Record<string, FieldSpec>> = Flat<
	{ -readonly [K in Exclude<keyof S, OptionalKeys<S>>]: FieldOf<S[K]> } & {
		-readonly [K in OptionalKeys<S>]?: FieldOf<S[K]>
	}
>

/**
 * A record with these fields and no others. A required field the reader refuses rejects the whole record,
 * so a list read with it leaves that record out.
 */
export const shape = <S extends Record<string, FieldSpec>>(fields: S): Reader<ShapeOf<S>> => {
	const entries = Object.entries(fields)

	return (json) => {
		if (!isRecord(json)) {
			return null
		}

		const out: Record<string, unknown> = {}

		for (const [key, spec] of entries) {
			const raw = Object.hasOwn(json, key) ? json[key] : undefined

			if (typeof spec === "function") {
				const value = spec(raw)

				if (value === null) {
					return null
				}

				out[key] = value
				continue
			}

			const value = raw === undefined || raw === null ? null : spec.read(raw)

			if (value !== null) {
				out[key] = value
			} else if (!spec[OPTIONAL]) {
				out[key] = spec.fallback
			}
		}

		return out as ShapeOf<S>
	}
}

/** Roblox's usual error answer. */
export const readErrorList = shape({
	errors: list(shape({ code: opt(asInt), message: opt(str) })),
})

/** `json?.a?.b?.c` for unknown JSON. */
export const field = <J>(json: J & Raw<J>, ...path: string[]): unknown => {
	let value: unknown = json

	for (const key of path) {
		if (!isRecord(value)) {
			return undefined
		}

		value = value[key]
	}

	return value
}
