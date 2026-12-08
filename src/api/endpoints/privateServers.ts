import { isRecord } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

// The endpoints Roblox's own private server configure page uses.

const API = "https://games.roblox.com/v1/vip-servers"

const record = (json: unknown) => (isRecord(json) ? json : null)

// Any 2xx means the change went through, whatever the body holds.
const changed = (json: unknown) => (isRecord(json) ? json : {})

export const privateServers = {
	get: defineEndpoint({
		url: (p: { id: number }) => `${API}/${p.id}`,
		parse: record,
	}),

	newLink: defineEndpoint({
		method: "PATCH",
		write: true,
		what: "make a new private server link",
		url: (p: { id: number }) => `${API}/${p.id}`,
		body: () => ({ newJoinCode: true }),
		parse: changed,
	}),

	setFriendsAllowed: defineEndpoint({
		method: "PATCH",
		write: true,
		what: "let friends join a private server, or not",
		url: (p: { id: number; allowed: boolean }) => `${API}/${p.id}/permissions`,
		body: (p) => ({ friendsAllowed: p.allowed }),
		parse: changed,
	}),
}
