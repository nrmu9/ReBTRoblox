import { bool, isId, isRecord, listOf, str } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { toUserId, type UserId } from "@/api/ids"

const USERS = "https://users.roblox.com/v1"

export interface RobloxUser {
	id: UserId
	name: string
	displayName: string
	hasVerifiedBadge: boolean
}

/** Bios come only with profiles/get, which applies who may see them. */
export interface UserDetails extends RobloxUser {
	/** ISO date. */
	created: string
	isBanned: boolean
}

export interface NamedUser extends RobloxUser {
	requestedUsername: string
}

export const readUser = (json: unknown): RobloxUser | null => {
	if (!isRecord(json) || !isId(json["id"]) || typeof json["name"] !== "string") {
		return null
	}

	return {
		id: toUserId(json["id"]),
		name: json["name"],
		displayName: str(json["displayName"]) || json["name"],
		hasVerifiedBadge: json["hasVerifiedBadge"] === true,
	}
}

const readDetails = (json: unknown): UserDetails | null => {
	const user = readUser(json)

	return user && isRecord(json)
		? {
				...user,
				created: str(json["created"]) ?? "",
				isBanned: bool(json["isBanned"]) ?? false,
			}
		: null
}

export const users = {
	/** At most BATCH.users at once. */
	byIds: defineEndpoint({
		method: "POST",
		write: false,
		// CORS may refuse the CSRF header on this host.
		csrf: false,
		url: () => `${USERS}/users`,
		body: (p: { userIds: readonly UserId[]; excludeBannedUsers?: boolean }) => ({
			userIds: p.userIds,
			excludeBannedUsers: p.excludeBannedUsers ?? false,
		}),
		parse: (json) => listOf(json, "data", readUser),
	}),

	byId: defineEndpoint({
		url: (p: { userId: UserId }) => `${USERS}/users/${p.userId}`,
		parse: readDetails,
	}),

	byUsernames: defineEndpoint({
		method: "POST",
		write: false,
		csrf: false,
		url: () => `${USERS}/usernames/users`,
		body: (p: { usernames: readonly string[]; excludeBannedUsers?: boolean }) => ({
			usernames: p.usernames,
			excludeBannedUsers: p.excludeBannedUsers ?? true,
		}),
		parse: (json) =>
			listOf(json, "data", (item) => {
				const user = readUser(item)
				return user && isRecord(item)
					? { ...user, requestedUsername: str(item["requestedUsername"]) ?? "" }
					: null
			}),
	}),

	authenticated: defineEndpoint({
		url: () => `${USERS}/users/authenticated`,
		parse: readUser,
	}),
}
