import { isRecord } from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"
import { CLIENT_USER_AGENT } from "@/platform/netRules"

// Only Roblox's client gets an answer, so these go from the background inside asRobloxClient.

const JOIN = "https://gamejoin.roblox.com"

const asClient = () => ({ "User-Agent": CLIENT_USER_AGENT })

const record = (json: unknown) => (isRecord(json) ? json : null)

/** What the join service says about a server, without joining it. */
const lookup = <P>(path: string, body: (params: P) => object) =>
	defineEndpoint({
		method: "POST",
		write: false,
		csrf: false,
		url: () => `${JOIN}/v1/${path}`,
		headers: asClient,
		body,
		parse: record,
	})

export const gamejoin = {
	serverInstance: lookup("join-game-instance", (p: { placeId: number; gameId: string }) => p),
	privateServer: lookup(
		"join-private-game",
		(p: { placeId: number; accessCode?: string | undefined; linkCode?: string | undefined }) => p,
	),
	friendServer: lookup("play-with-user", (p: { userIdToFollow: number }) => p),
	anyServer: lookup("join-game", (p: { placeId: number }) => p),

	/** Keeps a place in a friend's server while the client starts. */
	reserve: defineEndpoint({
		method: "POST",
		write: true,
		what: "keep a place in a friend's server",
		url: () => `${JOIN}/v2/play-with-user`,
		headers: asClient,
		body: (p: { userId: number }) => ({ userIdToFollow: p.userId }),
		parse: ignoreBody,
	}),
}
