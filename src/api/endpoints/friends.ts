import {
	asId,
	asInt,
	isId,
	isRecord,
	lengthOf,
	listOf,
	opt,
	readCount,
	readIdItem,
	readPage,
	shape,
	str,
	type Read,
} from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"

const FRIENDS = "https://friends.roblox.com/v1"

export type FollowList = "followers" | "followings"

const readFriendRequest = shape({
	id: asId,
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
		url: (p: { userId: number; cursor?: string; limit?: number }) =>
			`${FRIENDS}/users/${p.userId}/friends/find`,
		query: (p) => ({ limit: p.limit ?? 50, cursor: p.cursor || null }),
		parse: (json) => readPage(json, readIdItem, { items: "PageItems", next: "NextCursor" }),
	}),

	follows: defineEndpoint({
		url: (p: { userId: number; list: FollowList; cursor?: string; limit?: number }) =>
			`${FRIENDS}/users/${p.userId}/${p.list}`,
		query: (p) => ({ limit: p.limit ?? 100, sortOrder: "Desc", cursor: p.cursor || null }),
		parse: (json) => readPage(json, readIdItem),
	}),

	count: defineEndpoint({
		url: (p: { userId: number; list: "friends" | FollowList }) =>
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
		body: (p: { userIds: readonly number[] }) => ({ targetUserIds: p.userIds }),
		parse: (json) =>
			listOf(json, "followings", (item) =>
				isRecord(item) && isId(item["userId"]) && typeof item["isFollowed"] === "boolean"
					? { userId: item["userId"], isFollowed: item["isFollowed"] }
					: null,
			),
	}),

	/** "Friends", "NotFriends", "RequestSent" or "RequestReceived" for each. */
	statuses: defineEndpoint({
		url: (p: { userId: number; userIds: readonly number[] }) =>
			`${FRIENDS}/users/${p.userId}/friends/statuses`,
		query: (p) => ({ userIds: p.userIds.join(",") }),
		parse: (json) =>
			listOf(json, "data", (item) =>
				isRecord(item) && isId(item["id"])
					? { id: item["id"], status: str(item["status"]) ?? "" }
					: null,
			),
	}),

	unfriend: defineEndpoint({
		method: "POST",
		write: true,
		what: "unfriend someone",
		url: (p: { userId: number }) => `${FRIENDS}/users/${p.userId}/unfriend`,
		parse: ignoreBody,
	}),

	unfollow: defineEndpoint({
		method: "POST",
		write: true,
		what: "unfollow someone",
		url: (p: { userId: number }) => `${FRIENDS}/users/${p.userId}/unfollow`,
		parse: ignoreBody,
	}),

	acceptRequest: defineEndpoint({
		method: "POST",
		write: true,
		what: "accept a friend request",
		url: (p: { userId: number }) => `${FRIENDS}/users/${p.userId}/accept-friend-request`,
		parse: ignoreBody,
	}),

	declineRequest: defineEndpoint({
		method: "POST",
		write: true,
		what: "decline a friend request",
		url: (p: { userId: number }) => `${FRIENDS}/users/${p.userId}/decline-friend-request`,
		parse: ignoreBody,
	}),
}
