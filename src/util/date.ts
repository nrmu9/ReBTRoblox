const Months = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
]

const Days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

const Fixed = (num: number, len: number): string => {
	const str = String(num)
	const amt = len - str.length
	return amt > 0 ? "0".repeat(amt) + str : str
}

let DTF: Intl.DateTimeFormat | undefined

export const dateFormat = (input: Date | string, format: string): string => {
	const date = typeof input === "string" ? new Date(input) : input

	return format.replace(/a|A|Z|T|S(SS)?|ss?|mm?|HH?|hh?|D{1,4}|M{1,4}|YY(YY)?|'([^']|'')*'/g, (str) => {
		switch (str[0]) {
			case "'":
				return str.slice(1, -1).replace(/''/g, "'")
			case "a":
				return date.getHours() < 12 ? "am" : "pm"
			case "A":
				return date.getHours() < 12 ? "AM" : "PM"
			case "Z":
				return (
					("+" + -date.getTimezoneOffset() / 60)
						.replace(/^\D?(\D)/, "$1")
						.replace(/^(.)(.)$/, "$10$2") + "00"
				)
			case "T":
				if (!DTF) {
					DTF = new Intl.DateTimeFormat("en-us", { timeZoneName: "short" })
				}
				return String(DTF.format(date).split(" ")[1])
			case "Y":
				return ("" + date.getFullYear()).slice(-str.length)
			case "M":
				return str.length > 2
					? (Months[date.getMonth()] ?? "").slice(0, str.length > 3 ? 9 : 3)
					: Fixed(date.getMonth() + 1, str.length)
			case "D":
				return str.length > 2
					? (Days[date.getDay()] ?? "").slice(0, str.length > 3 ? 9 : 3)
					: str.length === 2
						? Fixed(date.getDate(), 2)
						: String(date.getDate())
			case "H":
				return Fixed(date.getHours(), str.length)
			case "h":
				return Fixed(date.getHours() % 12 || 12, str.length)
			case "m":
				return Fixed(date.getMinutes(), str.length)
			case "s":
				return Fixed(date.getSeconds(), str.length)
			case "S":
				return Fixed(date.getMilliseconds(), str.length)
			default:
				return "dapoop?"
		}
	})
}

type DateLike = Date | string | number

const timeOf = (date: DateLike): number =>
	date instanceof Date ? date.getTime() : typeof date === "string" ? new Date(date).getTime() : date

export const dateSince = (date: DateLike, relativeTo?: DateLike, short = false): string => {
	const now =
		relativeTo instanceof Date || typeof relativeTo === "string" || relativeTo
			? timeOf(relativeTo)
			: Date.now()
	const since = (now - timeOf(date)) / 1000

	if (Math.floor(since) <= 0) {
		return "Just now"
	}

	const y = Math.floor(since / 3600 / 24 / 365)
	if (y >= 1) {
		return Math.floor(y) + (short ? " yr" : " year" + (y < 2 ? "" : "s")) + " ago"
	}

	const M = Math.floor(since / 3600 / 24 / 31)
	if (M >= 1) {
		return Math.floor(M) + (short ? " mon" : " month" + (M < 2 ? "" : "s")) + " ago"
	}

	const w = Math.floor(since / 3600 / 24 / 7)
	if (w >= 1) {
		return Math.floor(w) + (short ? " wk" : " week" + (w < 2 ? "" : "s")) + " ago"
	}

	const d = Math.floor(since / 3600 / 24)
	if (d >= 1) {
		return Math.floor(d) + (short ? " dy" : " day" + (d < 2 ? "" : "s")) + " ago"
	}

	const h = Math.floor(since / 3600)
	if (h >= 1) {
		return Math.floor(h) + (short ? " hr" : " hour" + (h < 2 ? "" : "s")) + " ago"
	}

	const m = Math.floor(since / 60)
	if (m >= 1) {
		return Math.floor(m) + (short ? " min" : " minute" + (m < 2 ? "" : "s")) + " ago"
	}

	const s = Math.floor(since)
	return Math.floor(s) + (short ? " sec" : " second" + (Math.floor(s) === 1 ? "" : "s")) + " ago"
}

/** Any locale's date has a 4-digit year; counts like "29,900,013" never have a 4-digit group. */
export const looksLikeDate = (text: string): boolean => {
	const groups = text.match(/\d+/g)
	return groups?.length === 3 && groups.some((group) => group.length === 4)
}

let chicago: Intl.DateTimeFormat | undefined

// How far Chicago's clock is ahead of UTC at an instant, in ms: -6 hours in winter, -5 in summer.
const chicagoOffset = (at: number): number => {
	chicago ??= new Intl.DateTimeFormat("en-US", {
		timeZone: "America/Chicago",
		hourCycle: "h23",
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
		second: "numeric",
	})

	const parts: Record<string, number> = {}

	for (const part of chicago.formatToParts(at)) {
		parts[part.type] = Number(part.value)
	}

	const wall = Date.UTC(
		parts["year"] ?? 0,
		(parts["month"] ?? 1) - 1,
		parts["day"] ?? 1,
		parts["hour"] ?? 0,
		parts["minute"] ?? 0,
		parts["second"] ?? 0,
	)

	return wall - Math.floor(at / 1000) * 1000
}

// Before Roblox existed: its placeholder for no time is year 1.
const EARLIEST = Date.UTC(2004, 0, 1)
// Should Roblox start sending real UTC, the shift would land this far ahead or more.
const FUTURE_SLACK = 5 * 60e3

/**
 * A friend request's sentAt, which is Chicago's clock time marked as UTC.
 * null for a missing time, or the year 1 Roblox sends for none.
 */
export const readChicagoTime = (value: unknown, now = Date.now()): number | null => {
	const wall = typeof value === "string" ? Date.parse(value) : Number.NaN

	if (!Number.isFinite(wall) || wall < EARLIEST) {
		return null
	}

	// Asked twice, as the offset at the guess can differ near a clock change.
	const at = wall - chicagoOffset(wall - chicagoOffset(wall))
	return at > now + FUTURE_SLACK ? wall : at
}
