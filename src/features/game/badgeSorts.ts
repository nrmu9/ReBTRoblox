import { field, isRecord } from "@/api/check"
export interface GameBadge {
	id: number
	name: string
	description: string
	created: number
	updated: number
	/** The share of players who won it, from 0 to 1. */
	winRate: number
	wonYesterday: number
	wonEver: number
}

const time = (value: unknown): number => {
	const parsed = typeof value === "string" ? Date.parse(value) : NaN
	return Number.isFinite(parsed) ? parsed : 0
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0)

const text = (...values: unknown[]): string => {
	const found = values.find((value) => typeof value === "string" && value.trim())
	return typeof found === "string" ? found : ""
}

/** Disabled badges are left out, as Roblox's own list leaves them out. */
export const parseBadges = (list: unknown): GameBadge[] => {
	if (!Array.isArray(list)) {
		return []
	}

	return list.flatMap((entry: unknown): GameBadge[] => {
		const id = field(entry, "id")

		if (
			!isRecord(entry) ||
			typeof id !== "number" ||
			!Number.isSafeInteger(id) ||
			id <= 0 ||
			entry["enabled"] === false
		) {
			return []
		}

		return [
			{
				id,
				name: text(entry["displayName"], entry["name"]),
				description: text(entry["displayDescription"], entry["description"]),
				created: time(entry["created"]),
				updated: time(entry["updated"]),
				winRate: count(field(entry, "statistics", "winRatePercentage")),
				wonYesterday: count(field(entry, "statistics", "pastDayAwardedCount")),
				wonEver: count(field(entry, "statistics", "awardedCount")),
			},
		]
	})
}

export const BADGE_SORTS = {
	default: "Default",
	rarest: "Rarest",
	easiest: "Easiest",
	wonYesterday: "Most won yesterday",
	mostWon: "Most won ever",
	leastWon: "Least won ever",
	newest: "Newest",
	oldest: "Oldest",
	updated: "Recently updated",
	owned: "Owned first",
	notOwned: "Not owned first",
	name: "Name",
} as const

export type BadgeSort = keyof typeof BADGE_SORTS

export const isBadgeSort = (value: unknown): value is BadgeSort =>
	typeof value === "string" && Object.hasOwn(BADGE_SORTS, value)

export const needsOwnership = (sort: BadgeSort): boolean => sort === "owned" || sort === "notOwned"

/** Which date a sort is about, to show beside each badge. */
export const sortDate = (sort: BadgeSort): "created" | "updated" | null =>
	sort === "newest" || sort === "oldest" ? "created" : sort === "updated" ? "updated" : null

/** Ties keep Roblox's order, which is the order the badges were made in. */
export const sortBadges = (
	badges: readonly GameBadge[],
	sort: BadgeSort,
	owned: ReadonlySet<number> = new Set(),
): GameBadge[] => {
	const has = (badge: GameBadge) => Number(owned.has(badge.id))

	const compare: Record<BadgeSort, ((a: GameBadge, b: GameBadge) => number) | null> = {
		default: null,
		// Rarity only counts recent players, so all-time winners break its many ties.
		rarest: (a, b) => a.winRate - b.winRate || a.wonEver - b.wonEver,
		easiest: (a, b) => b.winRate - a.winRate || b.wonEver - a.wonEver,
		wonYesterday: (a, b) => b.wonYesterday - a.wonYesterday,
		mostWon: (a, b) => b.wonEver - a.wonEver,
		leastWon: (a, b) => a.wonEver - b.wonEver,
		newest: (a, b) => b.created - a.created,
		oldest: (a, b) => a.created - b.created,
		updated: (a, b) => b.updated - a.updated,
		owned: (a, b) => has(b) - has(a),
		notOwned: (a, b) => has(a) - has(b),
		name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
	}

	const by = compare[sort]
	return by ? badges.toSorted(by) : [...badges]
}
