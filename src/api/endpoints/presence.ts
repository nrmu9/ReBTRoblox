import { isId, isRecord, listOf } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

/** userPresenceType: 0 offline, 1 online, 2 in a game, 3 in Studio. */
export interface RobloxPresence {
	userId: number
	userPresenceType: number
	lastLocation?: string
	placeId?: number | null
	rootPlaceId?: number | null
	gameId?: string | null
	universeId?: number | null
}

// Kept whole, as the activity log stores what Roblox sent.
export const readPresence = (json: unknown): RobloxPresence | null =>
	isRecord(json) && isId(json["userId"]) && typeof json["userPresenceType"] === "number"
		? (json as unknown as RobloxPresence)
		: null

export const presence = {
	/** At most BATCH.presence at once. */
	ofUsers: defineEndpoint({
		method: "POST",
		write: false,
		// Sent without a token before the client existed; kept so, as CORS may refuse the header.
		csrf: false,
		url: () => "https://presence.roblox.com/v1/presence/users",
		body: (p: { userIds: readonly number[] }) => ({ userIds: p.userIds }),
		parse: (json) => listOf(json, "userPresences", readPresence),
	}),
}
