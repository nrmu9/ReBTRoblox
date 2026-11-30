import { isId, isRecord, listOf, str, withId, type WithId } from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"

const GROUPS = "https://groups.roblox.com"

/** What the batch lookup tells of a community. */
export interface GroupInfo {
	id: number
	name: string
	/** ISO date. */
	created: string
	hasVerifiedBadge: boolean
}

/** A community's own details, kept as Roblox sent them: memberCount, shout, owner and more. */
export type GroupDetails = WithId & { name: string }

const readInfo = (json: unknown): GroupInfo | null =>
	isRecord(json) && isId(json["id"])
		? {
				id: json["id"],
				name: str(json["name"]) ?? "",
				created: str(json["created"]) ?? "",
				hasVerifiedBadge: json["hasVerifiedBadge"] === true,
			}
		: null

const readDetails = (json: unknown): GroupDetails | null =>
	isRecord(json) && isId(json["id"]) && typeof json["name"] === "string" ? (json as GroupDetails) : null

export interface GroupMembership {
	group: { id: number; name: string } & Record<string, unknown>
	role: { name: string; rank: number } & Record<string, unknown>
	isPrimaryGroup: boolean
}

const readMembership = (json: unknown): GroupMembership | null => {
	if (!isRecord(json) || !isRecord(json["group"]) || !isId(json["group"]["id"])) {
		return null
	}

	const role = isRecord(json["role"]) ? json["role"] : {}

	return {
		group: { ...json["group"], id: json["group"]["id"], name: String(json["group"]["name"] ?? "") },
		role: { ...role, name: String(role["name"] ?? ""), rank: Number(role["rank"]) || 0 },
		isPrimaryGroup: json["isPrimaryGroup"] === true,
	}
}

export const groups = {
	/** At most BATCH.groups at once. */
	byIds: defineEndpoint({
		url: () => `${GROUPS}/v2/groups`,
		query: (p: { groupIds: readonly number[] }) => ({ groupIds: p.groupIds.join(",") }),
		parse: (json) => listOf(json, "data", readInfo),
	}),

	details: defineEndpoint({
		url: (p: { groupId: number }) => `${GROUPS}/v1/groups/${p.groupId}`,
		parse: readDetails,
	}),

	/** The communities you asked to join, each kept as Roblox sent it. */
	pending: defineEndpoint({
		url: () => `${GROUPS}/v1/user/groups/pending`,
		parse: (json) => listOf(json, "data", withId()),
	}),

	/** Every community someone is in, with their role; locked ones only when asked. */
	rolesOf: defineEndpoint({
		url: (p: { userId: number; includeLocked?: boolean }) =>
			`${GROUPS}/${p.includeLocked ? "v2" : "v1"}/users/${p.userId}/groups/roles`,
		query: (p) => ({ includeLocked: p.includeLocked || null }),
		parse: (json) => listOf(json, "data", readMembership),
	}),

	/** For yourself, this is leaving the community. */
	leave: defineEndpoint({
		method: "DELETE",
		write: true,
		what: "leave a community",
		url: (p: { groupId: number; userId: number }) => `${GROUPS}/v1/groups/${p.groupId}/users/${p.userId}`,
		parse: ignoreBody,
	}),
}
