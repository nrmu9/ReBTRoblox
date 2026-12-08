import {
	asId,
	bool,
	isId,
	isoTime,
	isRecord,
	listOf,
	num,
	opt,
	readPage,
	shape,
	str,
	type Read,
} from "@/api/check"
import { type BadgeId, asBadgeId, toBadgeId, type UniverseId, type UserId } from "@/api/ids"
import { defineEndpoint } from "@/api/endpoint"

const BADGES = "https://badges.roblox.com/v1"

export type SortOrder = "Asc" | "Desc"

export interface AwardedDate {
	badgeId: BadgeId
	/** ISO date. */
	awardedDate: string
}

export interface BadgeDetails {
	id: BadgeId
	name: string
	created: string
	updated: string
	awardedCount: number | null
	/** Won in the past day. */
	wonYesterday: number | null
	/** From 0 to 1 despite Roblox calling it a percentage. */
	winRate: number | null
}

const NO_STATISTICS = { pastDayAwardedCount: 0, awardedCount: 0, winRatePercentage: 0 }

/** A badge as a user's or a game's badge list has it. */
export const readBadge = shape({
	id: asBadgeId,
	name: opt(str, ""),
	displayName: opt(str, ""),
	description: opt(str, ""),
	displayDescription: opt(str, ""),
	enabled: opt(bool, true),
	created: opt(isoTime, 0),
	updated: opt(isoTime, 0),
	statistics: opt(
		shape({
			pastDayAwardedCount: opt(num, 0),
			awardedCount: opt(num, 0),
			/** From 0 to 1 despite the name. */
			winRatePercentage: opt(num, 0),
		}),
		NO_STATISTICS,
	),
	/** The game that awards it. */
	awarder: opt(shape({ id: asId }), null),
})

export type ListedBadge = Read<typeof readBadge>

const readAwarded = (item: unknown): AwardedDate | null =>
	isRecord(item) && isId(item["badgeId"])
		? { badgeId: toBadgeId(item["badgeId"]), awardedDate: str(item["awardedDate"]) ?? "" }
		: null

const readDetails = (json: unknown): BadgeDetails | null => {
	if (!isRecord(json) || !isId(json["id"])) {
		return null
	}

	const stats = isRecord(json["statistics"]) ? json["statistics"] : {}

	return {
		id: toBadgeId(json["id"]),
		name: str(json["name"]) ?? "",
		created: str(json["created"]) ?? "",
		updated: str(json["updated"]) ?? "",
		awardedCount: num(stats["awardedCount"]),
		wonYesterday: num(stats["pastDayAwardedCount"]),
		winRate: num(stats["winRatePercentage"]),
	}
}

export const badges = {
	ofUser: defineEndpoint({
		url: (p: { userId: UserId; limit: number; sortOrder: SortOrder; cursor?: string }) =>
			`${BADGES}/users/${p.userId}/badges`,
		query: (p) => ({ limit: p.limit, sortOrder: p.sortOrder, cursor: p.cursor }),
		parse: (json) => readPage(json, readBadge),
	}),

	ofUniverse: defineEndpoint({
		url: (p: {
			universeId: UniverseId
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
		parse: (json) => readPage(json, readBadge),
	}),

	awardedDates: defineEndpoint({
		url: (p: { userId: UserId; badgeIds: readonly BadgeId[] }) =>
			`${BADGES}/users/${p.userId}/badges/awarded-dates`,
		query: (p) => ({ badgeIds: p.badgeIds.join(",") }),
		parse: (json) => listOf(json, "data", readAwarded),
	}),

	details: defineEndpoint({
		url: (p: { badgeId: BadgeId }) => `${BADGES}/badges/${p.badgeId}`,
		parse: readDetails,
	}),
}
