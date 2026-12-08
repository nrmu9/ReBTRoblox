import { isId, isRecord, listOf } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import type { PlaceId, UniverseId } from "@/api/ids"

/** userPresenceType is a Presence, though Roblox may add more. */
export interface RobloxPresence {
	userId: number
	userPresenceType: number
	lastLocation?: string
	placeId?: PlaceId | null
	rootPlaceId?: PlaceId | null
	gameId?: string | null
	universeId?: UniverseId | null
}

// Kept whole because the activity log stores what Roblox sent.
export const readPresence = (json: unknown): RobloxPresence | null =>
	isRecord(json) && isId(json["userId"]) && typeof json["userPresenceType"] === "number"
		? (json as unknown as RobloxPresence)
		: null

export const presence = {
	/** At most BATCH.presence at once. */
	ofUsers: defineEndpoint({
		method: "POST",
		write: false,
		// CORS may refuse the CSRF header on this host.
		csrf: false,
		url: () => "https://presence.roblox.com/v1/presence/users",
		body: (p: { userIds: readonly number[] }) => ({ userIds: p.userIds }),
		parse: (json) => listOf(json, "userPresences", readPresence),
	}),
}
