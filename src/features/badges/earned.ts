import { dateFormat, dateSince } from "@/util/date"
import { badgeRarity } from "@/features/privateGames/status"
import { formatNumber } from "@/util"
import type { Awarded } from "@/api/cache/awarded"
import { type BadgeId, toBadgeId } from "@/api/ids"

// Roblox puts a locale in front of some addresses: /de/badges/1.
const BADGE_LINK = /^(?:\/[a-z]{2}(?:-[a-z]{2,3})?)?\/badges\/(\d+)(?:[/?#]|$)/i

export const badgeIdOfUrl = (href: string): BadgeId | null => {
	let path: string

	try {
		path = new URL(href, "https://www.roblox.com").pathname
	} catch {
		return null
	}

	const id = Number(path.match(BADGE_LINK)?.[1])
	return Number.isSafeInteger(id) && id > 0 ? toBadgeId(id) : null
}

/** "Dec 6, 2026", or "" when Roblox sent no date. */
export const earnedDay = (date: string): string => {
	const time = Date.parse(date)
	return Number.isNaN(time) ? "" : dateFormat(new Date(time), "MMM D, YYYY")
}

/** "Earned Dec 6, 2026", or "Earned" when Roblox sent no date. */
export const earnedLabel = (date: string): string => `Earned ${earnedDay(date)}`.trim()

/** The hover text, with the time and how long ago: "Earned Dec 6, 2026, 6:10 AM (1 day ago)". */
export const earnedTitle = (date: string, clock: string, now = Date.now()): string => {
	const time = Date.parse(date)

	if (Number.isNaN(time)) {
		return "Earned"
	}

	const at = new Date(time)
	return `Earned ${dateFormat(at, `MMM D, YYYY, ${clock}`)} (${dateSince(at, now)})`
}

/** "Builderman has 3 of 40 badges", or "" when some of the answers are missing. */
export const compareSummary = (name: string, found: ReadonlyMap<number, Awarded>, total: number): string => {
	if (found.size < total) {
		return ""
	}

	let has = 0
	for (const date of found.values()) {
		has += date === false ? 0 : 1
	}

	return `${name} has ${formatNumber(has)} of ${formatNumber(total)} ${total === 1 ? "badge" : "badges"}`
}

export type StatRow = [label: string, value: string]

/** A badge page's extra stats, named as the game's badge list names them. Stats Roblox didn't send are left out. */
export const badgeStatRows = (stats: { wonYesterday: number | null; winRate: number | null }): StatRow[] => {
	const rows: StatRow[] = []

	if (stats.wonYesterday !== null) {
		rows.push(["Won Yesterday", formatNumber(stats.wonYesterday)])
	}
	if (stats.winRate !== null) {
		rows.push(["Rarity", badgeRarity(stats.winRate * 100)])
	}

	return rows
}
