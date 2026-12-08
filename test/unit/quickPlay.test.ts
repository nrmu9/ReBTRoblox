import { test } from "node:test"
import assert from "node:assert/strict"
import { parsePlaceDetails } from "@/features/quickPlay/details"
import { parsePrivateServers as fromPage } from "@/features/quickPlay/servers"
import { endpointOf, loadEndpoints } from "@/api"
import { parseVipServer } from "@/features/servers/vipServers"

await loadEndpoints()

const place = (extra: Record<string, unknown>) => ({
	placeId: 10,
	universeId: 1,
	universeRootPlaceId: 10,
	name: "Game",
	isPlayable: true,
	reasonProhibited: "None",
	price: 0,
	...extra,
})

test("a playable game shows Play", () => {
	const info = parsePlaceDetails([place({})]).get(10)!
	assert.equal(info.state, "play")
	assert.equal(info.reason, "")
})

test("a paid game you don't own shows its price", () => {
	const info = parsePlaceDetails([
		place({ isPlayable: false, reasonProhibited: "PurchaseRequired", price: 400 }),
	]).get(10)!
	assert.equal(info.state, "buy")
	assert.equal(info.price, 400)
})

test("a paid game you own plays", () => {
	assert.equal(parsePlaceDetails([place({ price: 400 })]).get(10)!.state, "play")
})

test("anything else that can't be played is blocked with Roblox's reason", () => {
	const info = parsePlaceDetails([place({ isPlayable: false, reasonProhibited: "GameUnapproved" })]).get(
		10,
	)!
	assert.equal(info.state, "blocked")
	assert.equal(info.reason, "GameUnapproved")

	// A paid game's other places say PurchaseRequired with no price of their own.
	const sub = parsePlaceDetails([
		place({ isPlayable: false, reasonProhibited: "PurchaseRequired", price: 0 }),
	]).get(10)!
	assert.equal(sub.state, "blocked")
})

test("place details skip broken entries and fall back to the place as root", () => {
	const places = parsePlaceDetails([
		null,
		{ placeId: "x" },
		place({ placeId: 20, universeRootPlaceId: null }),
	])
	assert.deepEqual([...places.keys()], [20])
	assert.equal(places.get(20)!.rootPlaceId, 20)
	assert.equal(parsePlaceDetails(null).size, 0)
})

const parsePrivateServers = (json: unknown) => {
	const page = endpointOf("games.privateServers").parse(json)
	return page && fromPage(page)
}

const server = (extra: Record<string, unknown> = {}) => ({
	vipServerId: 5,
	accessCode: "aaaaaaaa-1111-2222-3333-444444444444",
	name: "Hangout",
	owner: { id: 9, name: "owner", displayName: "Owner" },
	players: [{}, {}],
	maxPlayers: 12,
	...extra,
})

test("private servers keep what the menu shows", () => {
	const list = parsePrivateServers({ gameJoinRestricted: false, data: [server()] })
	assert.deepEqual(list, {
		restricted: false,
		servers: [
			{
				vipServerId: 5,
				accessCode: "aaaaaaaa-1111-2222-3333-444444444444",
				name: "Hangout",
				ownerId: 9,
				ownerName: "Owner",
				players: 2,
				maxPlayers: 12,
			},
		],
	})
})

test("servers without a way in are left out", () => {
	const list = parsePrivateServers({
		data: [server({ accessCode: null }), server({ owner: null }), server()],
	})
	assert.equal(list?.servers.length, 1)
	assert.equal(parsePrivateServers(null), null)
	assert.equal(parsePrivateServers({ gameJoinRestricted: true, data: [] })?.restricted, true)
})

test("your own server counts only while it is active and paid for", () => {
	const read = (json: unknown) => parseVipServer(endpointOf("privateServers.get").parse(json))
	const usable = (json: Record<string, unknown>) => read({ permissions: {}, ...json })?.usable

	assert.equal(usable({ active: true, subscription: { expired: false } }), true)
	assert.equal(usable({ active: true }), true)
	assert.equal(usable({ active: false, subscription: { expired: false } }), false)
	assert.equal(usable({ active: true, subscription: { expired: true } }), false)
	assert.equal(read(null), null)
})
