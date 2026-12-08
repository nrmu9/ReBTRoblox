import { isId, isRecord } from "@/platform/pageInput"

// Pure so the page world reads JSON settings the same way without the setting table.

export interface JsonCodec<T> {
	readonly default: T
	read(data: unknown): T | null
	/** Defaults to storing the value itself. */
	write?(value: T): unknown
}

/** Falls back when the text is empty, broken or the wrong shape. */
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

/** A value that writes the same as the default is stored as "". */
export const encodeJson = <T>(codec: JsonCodec<T>, value: T): string => {
	const text = JSON.stringify(codec.write ? codec.write(value) : value)
	const fallback = JSON.stringify(codec.write ? codec.write(codec.default) : codec.default)
	return text === fallback ? "" : text
}

/** Other items are turned into strings because Roblox's ids sometimes come as numbers. */
export const readStringList = (data: unknown): readonly string[] | null =>
	Array.isArray(data) ? data.map(String) : null

/** For the page world, which gets the stored text. */
export const parseStringList = (text: string | undefined): readonly string[] =>
	parseJson(text, readStringList, [])

/** Ids of the kind `is` accepts. */
export const readIdsOf =
	<T extends number>(is: (value: unknown) => value is T) =>
	(data: unknown): readonly T[] | null =>
		Array.isArray(data) ? data.filter(is) : null

export const readIdList = readIdsOf(isId)

/** Drops values that `read` refuses. */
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
