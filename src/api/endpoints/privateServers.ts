import { bool, opt, shape, str, type Read } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

// The endpoints Roblox's own private server configure page uses.

const API = "https://games.roblox.com/v1/vip-servers"

const readServer = shape({
	link: opt(str, ""),
	permissions: shape({ friendsAllowed: opt(bool, false) }),
	active: opt(bool),
	subscription: opt(shape({ expired: opt(bool) })),
})

export type VipServerJson = Read<typeof readServer>

const readPermissions = shape({ friendsAllowed: opt(bool) })

export const privateServers = {
	get: defineEndpoint({
		url: (p: { id: number }) => `${API}/${p.id}`,
		parse: readServer,
	}),

	newLink: defineEndpoint({
		method: "PATCH",
		write: true,
		what: "make a new private server link",
		url: (p: { id: number }) => `${API}/${p.id}`,
		body: () => ({ newJoinCode: true }),
		// Any 2xx means the change went through, whatever the body holds.
		parse: (json) => ({ server: readServer(json) }),
	}),

	setFriendsAllowed: defineEndpoint({
		method: "PATCH",
		write: true,
		what: "let friends join a private server, or not",
		url: (p: { id: number; allowed: boolean }) => `${API}/${p.id}/permissions`,
		body: (p) => ({ friendsAllowed: p.allowed }),
		parse: (json) => readPermissions(json) ?? {},
	}),
}
