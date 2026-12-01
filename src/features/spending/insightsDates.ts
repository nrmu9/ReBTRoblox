// No imports, so the Insights view can use these without pulling the page script's modules into main.js.

// Days before each month in a leap year, so every date has one place whatever the year.
const MONTH_STARTS = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335] as const
export const DAYS_IN_YEAR = 366
export const HOURS = 24
export const WEEKDAYS = 7

/** A date's place in a leap year: the same date in two years lines up even when one has no 29 February. */
export const dayIndex = (at: number): number => {
	const date = new Date(at)
	return MONTH_STARTS[date.getMonth()]! + date.getDate() - 1
}

/** Local midnight, which isn't always 24 hours after the last one. */
export const dayStart = (at: number): number => {
	const date = new Date(at)
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Local midnight a number of days on. */
export const dayAt = (from: number, days: number): number => {
	const date = new Date(from)
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}

/** Days between two local midnights, whatever the clocks did in between. */
export const daysBetween = (from: number, to: number): number => Math.round((to - from) / 864e5)

/** The start of the local month a number of months on. */
export const monthAt = (at: number, months = 0): number => {
	const date = new Date(at)
	return new Date(date.getFullYear(), date.getMonth() + months, 1).getTime()
}

/** The local start of a month given as "2025-03". */
export const monthStart = (month: string): number => {
	const [year = Number.NaN, index = 1] = month.split("-").map(Number)
	return new Date(year, index - 1, 1).getTime()
}

/** Robux in and out over a stretch of time, by how they moved. */
export interface Flows {
	spent: number
	purchases: number
	bought: number
	premium: number
	earned: number
	received: number
	/** Cashed out, sent to others or taken by Roblox. */
	out: number
}

export interface MonthFlow extends Flows {
	month: string
}

export interface DayFlow extends Flows {
	/** Local midnight. */
	at: number
}

export const robuxIn = (flow: Flows): number => flow.bought + flow.premium + flow.earned + flow.received

/** How now compares to before, as a percent, or as times as much once that reads better. */
export const changeText = (now: number, before: number): string => {
	if (!before) {
		return ""
	}

	if (now >= before * 2) {
		const times = now / before
		return `${times < 10 ? Math.round(times * 10) / 10 : Math.round(times)} times as much as`
	}

	const change = Math.round(((now - before) / before) * 100)
	return change === 0 ? "the same as" : `${Math.abs(change)}% ${change > 0 ? "more than" : "less than"}`
}

/** How many months back the "last months" ranges reach. */
export const LAST_MONTHS = [3, 6, 12] as const
export type LastMonths = (typeof LAST_MONTHS)[number]

export type InsightsRange =
	| { type: "last"; months: LastMonths }
	| { type: "month"; month: string }
	| { type: "year"; year: number }
	| { type: "all" }
	/** Picked by dragging across a chart: local midnights, to is the day after the last. */
	| { type: "custom"; from: number; to: number }

export const isLastMonths = (value: unknown): value is LastMonths => LAST_MONTHS.includes(value as LastMonths)

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/

/** A range as stored, or null; the old "last12" reads as the last 12 months. */
export const readRange = (value: unknown): InsightsRange | null => {
	const range = value as Record<string, unknown> | null

	switch (range?.["type"]) {
		case "last12":
			return { type: "last", months: 12 }
		case "last":
			return isLastMonths(range["months"]) ? { type: "last", months: range["months"] } : null
		case "month":
			return typeof range["month"] === "string" && MONTH_KEY.test(range["month"])
				? { type: "month", month: range["month"] }
				: null
		case "year":
			return Number.isSafeInteger(range["year"])
				? { type: "year", year: range["year"] as number }
				: null
		case "all":
			return { type: "all" }
		case "custom": {
			const { from, to } = range
			return typeof from === "number" && typeof to === "number" && from < to
				? { type: "custom", from, to }
				: null
		}
		default:
			return null
	}
}
