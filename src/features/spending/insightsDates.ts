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

export interface MonthFlow {
	month: string
	spent: number
	purchases: number
	bought: number
	premium: number
	earned: number
	received: number
	/** Cashed out, sent to others or taken by Roblox. */
	out: number
}

export const robuxIn = (flow: MonthFlow): number => flow.bought + flow.premium + flow.earned + flow.received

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
