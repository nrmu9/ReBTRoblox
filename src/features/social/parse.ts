import { field, isId, isRecord } from "@/api/check"

// Reading Roblox's answers for the social and community features, kept apart from the page code.

export type LinkKind = "user" | "group" | "place" | "asset" | "bundle"

export interface RobloxLink {
	kind: LinkKind
	id: number
}

const PATHS: Array<[RegExp, LinkKind]> = [
	[/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?users\/(\d+)(?:\/|$)/i, "user"],
	[/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:groups|communities)\/(\d+)(?:\/|$)/i, "group"],
	[/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/(\d+)(?:\/|$)/i, "place"],
	[/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:catalog|library)\/(\d+)(?:\/|$)/i, "asset"],
	[/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?bundles\/(\d+)(?:\/|$)/i, "bundle"],
]

// Old links name the page and pass the id, like /Some-Game-place?id=123.
const LEGACY: Array<[RegExp, LinkKind]> = [
	[/-place$/i, "place"],
	[/-item$/i, "asset"],
]

const sameUrl = (text: string, href: string) => {
	const plain = (url: string) =>
		url
			.trim()
			.replace(/^https?:\/\//i, "")
			.replace(/^www\./i, "")
			.replace(/\/+$/, "")
			.toLowerCase()

	return plain(text) === plain(href)
}

/** Only a link that shows its own address, so a link someone named keeps its words. */
export const parseRobloxLink = (href: string, text: string): RobloxLink | null => {
	let url: URL

	try {
		url = new URL(href)
	} catch {
		return null
	}

	if (!/(^|\.)roblox\.com$/i.test(url.hostname) || !sameUrl(text, href)) {
		return null
	}

	for (const [pattern, kind] of PATHS) {
		const id = Number(pattern.exec(url.pathname)?.[1])

		if (isId(id)) {
			return { kind, id }
		}
	}

	const legacyId = Number(url.searchParams.get("id"))

	for (const [pattern, kind] of LEGACY) {
		if (pattern.test(url.pathname) && isId(legacyId)) {
			return { kind, id: legacyId }
		}
	}

	return null
}

export const COMMUNITY_SORTS = {
	default: "Default order",
	rank: "Highest rank",
	members: "Most members",
	name: "Name",
} as const

export type CommunitySort = keyof typeof COMMUNITY_SORTS

export interface Community {
	name: string
	role: string
	rank: number
	members: number
	/** Shared with whoever is looking, which puts it first in every order. */
	mutual?: boolean
}

/** Ties keep their earlier order, so Default is where each sort starts from. */
export const sortCommunities = <T extends Community>(list: readonly T[], by: CommunitySort): T[] => {
	const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
	const mutualFirst = (a: T, b: T) => Number(!!b.mutual) - Number(!!a.mutual)

	switch (by) {
		case "rank":
			return list.toSorted((a, b) => mutualFirst(a, b) || b.rank - a.rank)
		case "members":
			return list.toSorted((a, b) => mutualFirst(a, b) || b.members - a.members)
		case "name":
			return list.toSorted((a, b) => mutualFirst(a, b) || byName(a, b))
		default:
			return list.toSorted(mutualFirst)
	}
}

export const matchesFilter = (community: Community, filter: string): boolean => {
	const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean)
	const text = `${community.name} ${community.role}`.toLowerCase()
	return words.every((word) => text.includes(word))
}

export interface Membership {
	rank: number
	/** The community's owner is the one asking. */
	owned: boolean
	role: string
	primary: boolean
}

export const readMemberships = (json: unknown, me = 0): Map<number, Membership> => {
	const memberships = new Map<number, Membership>()

	for (const entry of isRecord(json) && Array.isArray(json["data"]) ? json["data"] : []) {
		const group = isRecord(entry) && isRecord(entry["group"]) ? entry["group"] : null
		const role = isRecord(entry) && isRecord(entry["role"]) ? entry["role"] : null

		if (group && isId(group["id"]) && role) {
			memberships.set(group["id"], {
				rank: Number(role["rank"]) || 0,
				// An owner can hold a lower role than the top one.
				owned: !!me && isRecord(group["owner"]) && group["owner"]["userId"] === me,
				role: typeof role["name"] === "string" ? role["name"] : "",
				primary: (entry as Record<string, unknown>)["isPrimaryGroup"] === true,
			})
		}
	}

	return memberships
}

// Roblox's number for the played together insight.
const INSIGHT_PLAYED_TOGETHER = 8

export const mostPlayedTogether = (json: unknown, userId: number): number | null => {
	const users = isRecord(json) && Array.isArray(json["userInsights"]) ? json["userInsights"] : []

	for (const user of users) {
		if (
			!isRecord(user) ||
			Number(user["targetUser"]) !== userId ||
			!Array.isArray(user["profileInsights"])
		) {
			continue
		}

		for (const insight of user["profileInsights"]) {
			const together = isRecord(insight) && insight["insightCase"] === INSIGHT_PLAYED_TOGETHER
			const universeId = together
				? field(insight, "playedTogetherInsight", "mostFrequentUniverseId")
				: null

			if (isId(Number(universeId))) {
				return Number(universeId)
			}
		}
	}

	return null
}

export const readBlocked = (json: unknown): { ids: number[]; cursor: string } => {
	const data = isRecord(json) && isRecord(json["data"]) ? json["data"] : null
	const listed = Array.isArray(data?.["blockedUsers"])
		? data["blockedUsers"].map((user: unknown) => (isRecord(user) ? user["blockedUserId"] : null))
		: Array.isArray(data?.["blockedUserIds"])
			? data["blockedUserIds"]
			: []

	return {
		ids: [...new Set(listed.map(Number).filter(isId))],
		cursor: typeof data?.["cursor"] === "string" ? data["cursor"] : "",
	}
}

export const sumVisits = (games: readonly unknown[]): number =>
	games.reduce<number>((total, game) => {
		const visits = isRecord(game) ? game["placeVisits"] : null
		return total + (Number.isSafeInteger(visits) ? (visits as number) : 0)
	}, 0)
