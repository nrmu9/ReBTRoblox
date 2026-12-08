import { asInt, bool, isId, isRecord, listOf, opt, shape, str, type Read } from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"
import { asGroupId, asUserId, type GroupId, toGroupId, type UserId } from "@/api/ids"

const GROUPS = "https://groups.roblox.com"

export interface GroupInfo {
	id: GroupId
	name: string
	/** ISO date. */
	created: string
	hasVerifiedBadge: boolean
}

const readInfo = (json: unknown): GroupInfo | null =>
	isRecord(json) && isId(json["id"])
		? {
				id: toGroupId(json["id"]),
				name: str(json["name"]) ?? "",
				created: str(json["created"]) ?? "",
				hasVerifiedBadge: json["hasVerifiedBadge"] === true,
			}
		: null

const readOwner = shape({ userId: asUserId, username: opt(str, ""), displayName: opt(str, "") })

const readShout = shape({
	body: opt(str, ""),
	/** ISO date. */
	updated: opt(str, null),
	poster: opt(shape({ userId: opt(asUserId), username: opt(str, ""), displayName: opt(str, "") }), null),
})

/** Also reads the answer Roblox's own community page asked for. */
export const readGroupDetails = shape({
	id: asGroupId,
	name: str,
	description: opt(str, ""),
	owner: opt(readOwner, null),
	shout: opt(readShout, null),
	memberCount: opt(asInt, null),
	hasVerifiedBadge: opt(bool, false),
})

export type GroupDetails = Read<typeof readGroupDetails>

const readMembership = shape({
	group: shape({
		id: asGroupId,
		name: opt(str, ""),
		memberCount: opt(asInt, null),
		owner: opt(readOwner, null),
	}),
	role: opt(shape({ name: opt(str, ""), rank: opt(asInt, 0) }), { name: "", rank: 0 }),
	isPrimaryGroup: opt(bool, false),
})

export type GroupMembership = Read<typeof readMembership>

const readPendingGroup = shape({ id: asGroupId, name: str, memberCount: opt(asInt, null) })

export const groups = {
	/** At most BATCH.groups at once. */
	byIds: defineEndpoint({
		url: () => `${GROUPS}/v2/groups`,
		query: (p: { groupIds: readonly GroupId[] }) => ({ groupIds: p.groupIds.join(",") }),
		parse: (json) => listOf(json, "data", readInfo),
	}),

	details: defineEndpoint({
		url: (p: { groupId: GroupId }) => `${GROUPS}/v1/groups/${p.groupId}`,
		parse: readGroupDetails,
	}),

	pending: defineEndpoint({
		url: () => `${GROUPS}/v1/user/groups/pending`,
		parse: (json) => listOf(json, "data", readPendingGroup),
	}),

	rolesOf: defineEndpoint({
		url: (p: { userId: UserId; includeLocked?: boolean }) =>
			`${GROUPS}/${p.includeLocked ? "v2" : "v1"}/users/${p.userId}/groups/roles`,
		query: (p) => ({ includeLocked: p.includeLocked || null }),
		parse: (json) => listOf(json, "data", readMembership),
	}),

	/** With the signed-in user's own id this leaves the community. */
	leave: defineEndpoint({
		method: "DELETE",
		write: true,
		what: "leave a community",
		url: (p: { groupId: GroupId; userId: UserId }) =>
			`${GROUPS}/v1/groups/${p.groupId}/users/${p.userId}`,
		parse: ignoreBody,
	}),
}
