import { DAY, HOUR, MINUTE, SECOND } from "@/util/time"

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
			case "Z": {
				// Offsets can be 30 or 45 minutes.
				const offset = -date.getTimezoneOffset()
				const minutes = Math.abs(offset)
				return `${offset < 0 ? "-" : "+"}${Fixed(Math.floor(minutes / 60), 2)}${Fixed(minutes % 60, 2)}`
			}
			case "T":
				DTF ??= new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
				return DTF.formatToParts(date).find((part) => part.type === "timeZoneName")?.value ?? ""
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

// The UI text is English.
export const UI_LOCALE = "en-US"

// A month counts as 31 days.
const SINCE_UNITS: readonly [unit: Intl.RelativeTimeFormatUnit, ms: number][] = [
	["year", 365 * DAY],
	["month", 31 * DAY],
	["week", 7 * DAY],
	["day", DAY],
	["hour", HOUR],
	["minute", MINUTE],
	["second", SECOND],
]

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>()

export const dateSince = (date: DateLike, relativeTo?: DateLike, short = false): string => {
	const now =
		relativeTo instanceof Date || typeof relativeTo === "string" || relativeTo
			? timeOf(relativeTo)
			: Date.now()
	const since = now - timeOf(date)

	if (!(since >= SECOND)) {
		return "Just now"
	}

	const style = short ? "short" : "long"
	let format = relativeFormats.get(style)

	if (!format) {
		format = new Intl.RelativeTimeFormat(UI_LOCALE, { numeric: "always", style })
		relativeFormats.set(style, format)
	}

	const [unit, ms] = SINCE_UNITS.find(([, ms]) => since >= ms) ?? ["second", SECOND]
	return format.format(-Math.floor(since / ms), unit)
}

/** Any locale's date has a 4-digit year. Counts like "29,900,013" never have a 4-digit group. */
export const looksLikeDate = (text: string): boolean => {
	const groups = text.match(/\d+/g)
	return groups?.length === 3 && groups.some((group) => group.length === 4)
}

let chicago: Intl.DateTimeFormat | undefined

// Chicago's offset from UTC in ms at an instant. It is -6 hours in winter and -5 in summer.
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

	return wall - Math.floor(at / SECOND) * SECOND
}

// Before Roblox existed. Its placeholder for no time is year 1.
const EARLIEST = Date.UTC(2004, 0, 1)
// If Roblox starts sending real UTC, the shift would land at least this far ahead.
const FUTURE_SLACK = 5 * MINUTE

/**
 * A friend request's sentAt, which is Chicago's clock time marked as UTC.
 * Null for a missing time or for the year 1 Roblox sends for none.
 */
export const readChicagoTime = (value: unknown, now = Date.now()): number | null => {
	const wall = typeof value === "string" ? Date.parse(value) : Number.NaN

	if (!Number.isFinite(wall) || wall < EARLIEST) {
		return null
	}

	// Asked twice because the offset at the guess can differ near a clock change.
	const at = wall - chicagoOffset(wall - chicagoOffset(wall))
	return at > now + FUTURE_SLACK ? wall : at
}
