import { test } from "node:test"
import assert from "node:assert/strict"
import { parseVipServer as fromJson, writeError } from "@/features/servers/vipServers"
import { endpointOf, loadEndpoints } from "@/api"
import { getSettingDef } from "@/features/settings"
import { decodeJson } from "@/platform/settings/json"

await loadEndpoints()

const parseVipServer = (json: unknown) => fromJson(endpointOf("privateServers.get").parse(json))

test("a private server's link and permissions are read from Roblox's answer", () => {
	assert.deepEqual(
		parseVipServer({
			id: 1,
			active: true,
			subscription: { expired: false },
			permissions: { friendsAllowed: true, users: [] },
			link: "https://www.roblox.com/share?code=abc&type=Server",
		}),
		{ link: "https://www.roblox.com/share?code=abc&type=Server", friendsAllowed: true, usable: true },
	)

	assert.deepEqual(
		parseVipServer({ active: true, subscription: { expired: true }, permissions: {}, link: "" }),
		{ link: null, friendsAllowed: false, usable: false },
	)

	assert.equal(parseVipServer({ errors: [{ code: 0 }] }), null)
	assert.equal(parseVipServer(null), null)
})

test("write errors say what happened", () => {
	assert.ok(/limiting/.test(writeError(429, false)))
	assert.ok(/check it's you/.test(writeError(403, true)))
	assert.ok(/didn't allow/.test(writeError(403, false)))
	assert.ok(/Try again/.test(writeError(500, false)))
})

test("the hidden server list survives bad values", () => {
	const codec = getSettingDef("gamedetails.hiddenPrivateServers")?.json
	assert.ok(codec)
	assert.deepEqual(decodeJson(codec, '["1",2]'), ["1", "2"])
	assert.deepEqual(decodeJson(codec, ""), [])
	assert.deepEqual(decodeJson(codec, "{nope"), [])
	assert.deepEqual(decodeJson(codec, '{"a":1}'), [])
})
