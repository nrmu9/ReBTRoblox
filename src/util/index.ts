import { UI_LOCALE } from "@/util/date"
import { applyUnknown, getUnknown } from "@/util/unknown"

export function assert(value: unknown, ...args: unknown[]): asserts value {
	if (!value) {
		throw new Error(args.map(String).join(" "))
	}
}

/** For a value the code knows is there, such as an index in range. Throws if it isn't. */
export const must = <T>(value: T | null | undefined, what = "value"): T => {
	if (value === null || value === undefined) {
		throw new Error(`${what} is missing`)
	}

	return value
}

/** A thrown value's message. Read by shape, as an error from another realm isn't instanceof Error. */
export const messageOf = (error: unknown): string => {
	const message = typeof error === "object" && error !== null ? getUnknown(error, "message") : undefined
	return typeof message === "string" ? message : String(error)
}

export const assertWarn = <T>(value: T, ...args: unknown[]): T => {
	if (!value) {
		console.warn(...args)
	}
	return value
}

/** A key the object has itself, such as a row of a lookup table written as a literal. */
export const isOwnKey = <T extends object>(object: T, key: PropertyKey): key is keyof T =>
	Object.hasOwn(object, key)

/** Object.keys of a lookup table written as a literal, typed as its keys. */
export const keysOf = <T extends object>(table: T): (keyof T & string)[] =>
	Object.keys(table).filter((key) => isOwnKey(table, key))

export const hashString = (str: string): string => {
	let hash = 0

	for (let index = 0, len = str.length; index < len; index++) {
		hash = ((hash << 5) - hash + str.charCodeAt(index)) | 0
	}

	return (hash >>> 0).toString(16).toUpperCase()
}

export const stringToBuffer = (str: string): ArrayBuffer => {
	const buffer = new ArrayBuffer(str.length)
	const view = new Uint8Array(buffer)

	for (let index = str.length; index--;) {
		view[index] = str.charCodeAt(index)
	}

	return buffer
}

export const bufferToString = (source: ArrayBuffer | Uint8Array): string => {
	const view = source instanceof ArrayBuffer ? new Uint8Array(source) : source

	// Most are a few letters, where spreading costs more than the letters.
	if (view.length < 32) {
		let text = ""

		for (let i = 0; i < view.length; i++) {
			text += String.fromCharCode(view[i] ?? 0)
		}

		return text
	}

	const parts: string[] = []

	for (let index = 0; index < view.length; index += 0x8000) {
		parts.push(String.fromCharCode(...view.subarray(index, index + 0x8000)))
	}

	return parts.join("")
}

export const ready = (fn: () => void): void => {
	if (document.readyState !== "loading") {
		fn()
	} else {
		document.addEventListener("DOMContentLoaded", fn, { once: true })
	}
}

export const formatFileName = (name: string, fallback: string): string => {
	const cleaned = name
		.normalize("NFKD")
		// accents split off by NFKD, plus the variation and keycap marks that trail emoji
		.replace(/\p{M}/gu, "")
		.replace(/\p{Extended_Pictographic}/gu, "")
		// control and format codepoints
		.replace(/\p{C}/gu, "")
		// reserved in filenames on Windows
		.replace(/[<>:"/\\|?*]/g, "")
		// so the name survives a shell unquoted
		.replace(/\s+/g, "_")
		// a leading or trailing dot makes a hidden or malformed file
		.replace(/^[_.\s]+|[_.\s]+$/g, "")

	// Reserved device names still resolve even with an extension appended.
	if (!cleaned || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned)) {
		return fallback
	}

	return cleaned.slice(0, 100)
}

export const onceFn = <T extends (...args: never[]) => unknown>(fn: T): T => {
	let called = false
	let result: unknown

	return function (this: unknown, ...args: Parameters<T>) {
		if (!called) {
			called = true
			result = applyUnknown(fn, this, args)
		}

		return result
	} as T
}

export { delay } from "@/util/delay"

let numberFormat: Intl.NumberFormat | undefined

const isNumeric = (text: string): text is Intl.StringNumericLiteral =>
	!!text.trim() && Number.isFinite(Number(text))

/** 1234567.5 becomes 1,234,567.5, and -1204 becomes -1,204. */
export const formatNumber = (num: number | string): string => {
	numberFormat ??= new Intl.NumberFormat(UI_LOCALE, { maximumFractionDigits: 20 })
	return typeof num === "number" || isNumeric(num) ? numberFormat.format(num) : num
}

/** A name as Roblox writes it in a page's address, such as /games/1/My-Game. */
export const formatUrlName = (name: string, def = "Name") =>
	encodeURIComponent(
		name
			.replace(/[']/g, "")
			.replace(/\W+/g, "-")
			.replace(/^-+|-+$/g, "") || def,
	)
