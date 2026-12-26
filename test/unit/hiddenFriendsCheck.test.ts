import { test } from "node:test"
import assert from "node:assert/strict"
import { homeFunctions } from "@/pageWorld/home"

const access = "Granted"

Object.assign(globalThis, {
	window: globalThis,
	document: new EventTarget(),
	XMLHttpRequest: class {
		open() {}
		send() {}
	},
})

globalThis.fetch = (async () => new Response(JSON.stringify({ access }))) as typeof fetch

homeFunctions.initReactFriends()

const CHECK = "https://apis.roblox.com/access-management/v1/upsell-feature-access"
const accessOf = async (query: string) => (await (await fetch(`${CHECK}?${query}`)).json()) as unknown

test("Roblox's own rule no longer hides a friend list it still sends", async () => {
	assert.deepEqual(await accessOf("featureName=MustHideConnections&extraParameters=W10="), {
		access: "Denied",
	})
})

test("other access checks keep Roblox's answer", async () => {
	assert.deepEqual(await accessOf("featureName=IsRobloxPlusSubscribed"), { access: "Granted" })
	assert.deepEqual(await accessOf("featureName=MustHideConnectionsToo"), { access: "Granted" })
})
