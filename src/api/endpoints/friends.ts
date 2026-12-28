import {
	asInt,
	isId,
	isRecord,
	lengthOf,
	listOf,
	opt,
	readCount,
	readPage,
	shape,
	str,
	type Read,
} from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"
import { asUserId, toUserId, type UserId } from "@/api/ids"

const readUserIdItem = (item: unknown): UserId | null => (isRecord(item) ? asUserId(item["id"]) : null)

/** Roblox lists some friends as -1, "Unavailable". They still count as friends. */
const readListedFriend = (item: unknown): { id: UserId | null } | null => {
	const id = readUserIdItem(item)
	return id !== null || (isRecord(item) && item["id"] === -1) ? { id } : null
}

const FRIENDS = "https://friends.roblox.com/v1"

export type FollowList = "followers" | "followings"

const readFriendRequest = shape({
	/** The sender. */
	id: asUserId,
	friendRequest: opt(
		shape({
			sentAt: opt(str),
			originSourceType: opt(str),
			sourceUniverseId: opt(asInt),
		}),
		{},
	),
	// Only how many there are is kept.
	mutualFriendsList: opt(lengthOf, 0),
})

export type FriendRequestEntry = Read<typeof readFriendRequest>

/** Also reads the pages Roblox's own list loads. */
export const readFriendRequests = (json: unknown) => readPage(json, readFriendRequest)

export const friends = {
	find: defineEndpoint({
		url: (p: { userId: UserId; cursor?: string; limit?: number }) =>
			`${FRIENDS}/users/${p.userId}/friends/find`,
		query: (p) => ({ limit: p.limit ?? 50, cursor: p.cursor || null }),
		parse: (json) => readPage(json, readUserIdItem, { items: "PageItems", next: "NextCursor" }),
	}),

	/** The same list with its "Unavailable" friends, whose id is null. */
	findListed: defineEndpoint({
		url: (p: { userId: UserId; cursor?: string; limit?: number }) =>
			`${FRIENDS}/users/${p.userId}/friends/find`,
		query: (p) => ({ limit: p.limit ?? 50, cursor: p.cursor || null }),
		parse: (json) => readPage(json, readListedFriend, { items: "PageItems", next: "NextCursor" }),
	}),

	follows: defineEndpoint({
		url: (p: { userId: UserId; list: FollowList; cursor?: string; limit?: number }) =>
			`${FRIENDS}/users/${p.userId}/${p.list}`,
		query: (p) => ({ limit: p.limit ?? 100, sortOrder: "Desc", cursor: p.cursor || null }),
		parse: (json) => readPage(json, readUserIdItem),
	}),

	count: defineEndpoint({
		url: (p: { userId: UserId; list: "friends" | FollowList }) =>
			`${FRIENDS}/users/${p.userId}/${p.list}/count`,
		parse: readCount,
	}),

	requests: defineEndpoint({
		url: (_: { cursor?: string }) => `${FRIENDS}/my/friends/requests`,
		query: (p) => ({ limit: 100, sortOrder: "Desc", cursor: p.cursor || null }),
		parse: readFriendRequests,
	}),

	requestCount: defineEndpoint({
		url: () => `${FRIENDS}/user/friend-requests/count`,
		parse: readCount,
	}),

	followingExists: defineEndpoint({
		method: "POST",
		write: false,
		url: () => `${FRIENDS}/user/following-exists`,
		body: (p: { userIds: readonly UserId[] }) => ({ targetUserIds: p.userIds }),
		parse: (json) =>
			listOf(json, "followings", (item) =>
				isRecord(item) && isId(item["userId"]) && typeof item["isFollowed"] === "boolean"
					? { userId: toUserId(item["userId"]), isFollowed: item["isFollowed"] }
					: null,
			),
	}),

	/** "Friends", "NotFriends", "RequestSent" or "RequestReceived" for each. */
	statuses: defineEndpoint({
		url: (p: { userId: UserId; userIds: readonly UserId[] }) =>
			`${FRIENDS}/users/${p.userId}/friends/statuses`,
		query: (p) => ({ userIds: p.userIds.join(",") }),
		parse: (json) =>
			listOf(json, "data", (item) =>
				isRecord(item) && isId(item["id"])
					? { id: toUserId(item["id"]), status: str(item["status"]) ?? "" }
					: null,
			),
	}),

	unfriend: defineEndpoint({
		method: "POST",
		write: true,
		what: "unfriend someone",
		url: (p: { userId: UserId }) => `${FRIENDS}/users/${p.userId}/unfriend`,
		parse: ignoreBody,
	}),

	unfollow: defineEndpoint({
		method: "POST",
		write: true,
		what: "unfollow someone",
		url: (p: { userId: UserId }) => `${FRIENDS}/users/${p.userId}/unfollow`,
		parse: ignoreBody,
	}),

	acceptRequest: defineEndpoint({
		method: "POST",
		write: true,
		what: "accept a friend request",
		url: (p: { userId: UserId }) => `${FRIENDS}/users/${p.userId}/accept-friend-request`,
		parse: ignoreBody,
	}),

	declineRequest: defineEndpoint({
		method: "POST",
		write: true,
		what: "decline a friend request",
		url: (p: { userId: UserId }) => `${FRIENDS}/users/${p.userId}/decline-friend-request`,
		parse: ignoreBody,
	}),
}
