import { isId, isRecord } from "@/platform/pageInput"

// Pure, so the page world reads JSON settings the same way without the setting table.

/** How a JSON setting turns its stored text into a value and back. */
export interface JsonCodec<T> {
	readonly default: T
	/** Null when the data is not a T. */
	read(data: unknown): T | null
	/** The data to store; left out, the value itself. */
	write?(value: T): unknown
}

/** The value in a JSON setting's text, or the fallback when it is empty, broken or the wrong shape. */
export const parseJson = <T>(text: unknown, read: (data: unknown) => T | null, fallback: T): T => {
	if (typeof text !== "string" || !text) {
		return fallback
	}

	try {
		return read(JSON.parse(text)) ?? fallback
	} catch {
		return fallback
	}
}

export const decodeJson = <T>(codec: JsonCodec<T>, text: unknown): T =>
	parseJson(text, codec.read, codec.default)

/** The text to store; a value that writes the same as the default is stored as "", the stored default. */
export const encodeJson = <T>(codec: JsonCodec<T>, value: T): string => {
	const text = JSON.stringify(codec.write ? codec.write(value) : value)
	const fallback = JSON.stringify(codec.write ? codec.write(codec.default) : codec.default)
	return text === fallback ? "" : text
}

/** A list of strings; other items are turned into strings, as Roblox's ids sometimes come as numbers. */
export const readStringList = (data: unknown): readonly string[] | null =>
	Array.isArray(data) ? data.map(String) : null

/** A string list setting's stored text, as the page world gets it. */
export const parseStringList = (text: string | undefined): readonly string[] =>
	parseJson(text, readStringList, [])

export const readIdList = (data: unknown): readonly number[] | null =>
	Array.isArray(data) ? data.filter(isId) : null

/** A record whose values `read` accepts; the others are dropped. */
export const recordOf =
	<T>(read: (value: unknown) => T | null) =>
	(data: unknown): Readonly<Record<string, T>> | null => {
		if (!isRecord(data)) {
			return null
		}

		const kept: [string, T][] = []

		for (const [key, value] of Object.entries(data)) {
			const item = read(value)

			if (item !== null) {
				kept.push([key, item])
			}
		}

		// fromEntries defines own keys, so a "__proto__" key can't swap the prototype.
		return Object.fromEntries(kept)
	}
