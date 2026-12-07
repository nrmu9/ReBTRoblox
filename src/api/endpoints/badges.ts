import { isId, isRecord, listOf, num, readPage, str, withId } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const BADGES = "https://badges.roblox.com/v1"

export type SortOrder = "Asc" | "Desc"

export interface AwardedDate {
	badgeId: number
	/** ISO date. */
	awardedDate: string
}

export interface BadgeDetails {
	id: number
	name: string
	created: string
	updated: string
	awardedCount: number | null
	/** Won in the past day. */
	wonYesterday: number | null
	/** Share of the game's players who won it, 0 to 1 despite Roblox calling it a percentage. */
	winRate: number | null
}

const readAwarded = (item: unknown): AwardedDate | null =>
	isRecord(item) && isId(item["badgeId"])
		? { badgeId: item["badgeId"], awardedDate: str(item["awardedDate"]) ?? "" }
		: null

const readDetails = (json: unknown): BadgeDetails | null => {
	if (!isRecord(json) || !isId(json["id"])) {
		return null
	}

	const stats = isRecord(json["statistics"]) ? json["statistics"] : {}

	return {
		id: json["id"],
		name: str(json["name"]) ?? "",
		created: str(json["created"]) ?? "",
		updated: str(json["updated"]) ?? "",
		awardedCount: num(stats["awardedCount"]),
		wonYesterday: num(stats["pastDayAwardedCount"]),
		winRate: num(stats["winRatePercentage"]),
	}
}

export const badges = {
	/** A page of someone's badges, kept as Roblox sent each; an empty cursor is still sent if given. */
	ofUser: defineEndpoint({
		url: (p: { userId: number; limit: number; sortOrder: SortOrder; cursor?: string }) =>
			`${BADGES}/users/${p.userId}/badges`,
		query: (p) => ({ limit: p.limit, sortOrder: p.sortOrder, cursor: p.cursor }),
		parse: (json) => readPage(json, withId()),
	}),

	/** A page of a game's badges, in the language Roblox's own page asked for when given. */
	ofUniverse: defineEndpoint({
		url: (p: {
			universeId: number
			limit: number
			sortOrder: SortOrder
			cursor?: string
			languageCode?: string | null
		}) => `${BADGES}/universes/${p.universeId}/badges`,
		query: (p) => ({
			languageCode: p.languageCode,
			limit: p.limit,
			sortOrder: p.sortOrder,
			cursor: p.cursor || null,
		}),
		parse: (json) => readPage(json, withId()),
	}),

	/** Which of these badges someone has, and when they got each. */
	awardedDates: defineEndpoint({
		url: (p: { userId: number; badgeIds: readonly number[] }) =>
			`${BADGES}/users/${p.userId}/badges/awarded-dates`,
		query: (p) => ({ badgeIds: p.badgeIds.join(",") }),
		parse: (json) => listOf(json, "data", readAwarded),
	}),

	details: defineEndpoint({
		url: (p: { badgeId: number }) => `${BADGES}/badges/${p.badgeId}`,
		parse: readDetails,
	}),
}
