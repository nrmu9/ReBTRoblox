import { isId, isRecord, listOf } from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"

const GROUPS = "https://groups.roblox.com"

export interface GroupMembership {
	group: { id: number; name: string } & Record<string, unknown>
	role: { name: string; rank: number } & Record<string, unknown>
}

const readMembership = (json: unknown): GroupMembership | null => {
	if (!isRecord(json) || !isRecord(json["group"]) || !isId(json["group"]["id"])) {
		return null
	}

	const role = isRecord(json["role"]) ? json["role"] : {}

	return {
		group: { ...json["group"], id: json["group"]["id"], name: String(json["group"]["name"] ?? "") },
		role: { ...role, name: String(role["name"] ?? ""), rank: Number(role["rank"]) || 0 },
	}
}

export const groups = {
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
