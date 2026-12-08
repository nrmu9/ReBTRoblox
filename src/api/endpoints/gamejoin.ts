import { num, opt, present, shape, str, type Read } from "@/api/check"
import type { PlaceId, UserId } from "@/api/ids"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"
import { CLIENT_USER_AGENT } from "@/platform/netRules"

// Only Roblox's client gets an answer, so these go from the background inside asRobloxClient.

const JOIN = "https://gamejoin.roblox.com"

const asClient = () => ({ "User-Agent": CLIENT_USER_AGENT })

/** A refused lookup answers in the same shape, with an error status. */
export const readJoinAnswer = shape({
	status: opt(num, null),
	message: opt(str, null),
	/** Read by src/features/servers/format.ts, which the page world shares. */
	joinScript: opt(present, null),
})

export type JoinAnswer = Read<typeof readJoinAnswer>

/** Asks the join service about a server without joining it. */
const lookup = <P>(path: string, body: (params: P) => object) =>
	defineEndpoint({
		method: "POST",
		write: false,
		csrf: false,
		url: () => `${JOIN}/v1/${path}`,
		headers: asClient,
		body,
		parse: readJoinAnswer,
	})

export const gamejoin = {
	serverInstance: lookup("join-game-instance", (p: { placeId: PlaceId; gameId: string }) => p),
	privateServer: lookup(
		"join-private-game",
		(p: { placeId: PlaceId; accessCode?: string | undefined; linkCode?: string | undefined }) => p,
	),
	friendServer: lookup("play-with-user", (p: { userIdToFollow: number }) => p),
	anyServer: lookup("join-game", (p: { placeId: PlaceId }) => p),

	/** Keeps a place in a friend's server while the client starts. */
	reserve: defineEndpoint({
		method: "POST",
		write: true,
		what: "keep a place in a friend's server",
		url: () => `${JOIN}/v2/play-with-user`,
		body: (p: { userId: UserId }) => ({ userIdToFollow: p.userId }),
		parse: ignoreBody,
	}),
}
