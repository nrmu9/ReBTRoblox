// Any script on the page can send the same events, so nothing from the page world is trusted.

export const isInt = (value: unknown): value is number => Number.isSafeInteger(value)

/** A whole number from 0 up. */
export const isCount = (value: unknown): value is number => isInt(value) && value >= 0

export const isId = (value: unknown): value is number => isInt(value) && value > 0

/** Keys that would reach an object's prototype. */
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"])

export const isKey = (value: unknown, max = 200): value is string =>
	typeof value === "string" && value.length > 0 && value.length <= max && !UNSAFE_KEYS.has(value)

export const isText = (value: unknown, max = 500): value is string =>
	typeof value === "string" && value.length <= max

export const isRobloxUrl = (value: unknown): value is string => {
	if (typeof value !== "string" || value.length > 2000) {
		return false
	}

	try {
		const url = new URL(value)
		return (
			url.protocol === "https:" &&
			(url.hostname === "roblox.com" || url.hostname.endsWith(".roblox.com"))
		)
	} catch {
		return false
	}
}

export const isOneOf = <const T extends readonly string[]>(value: unknown, options: T): value is T[number] =>
	typeof value === "string" && options.includes(value)

export const isFlag = (value: unknown): value is boolean => typeof value === "boolean"

export const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value)

/** Array.isArray for a value or a list of values, which keeps the list readonly. */
export const isList = <T>(value: T | readonly T[]): value is readonly T[] => Array.isArray(value)
