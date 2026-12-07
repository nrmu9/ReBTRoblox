import { test } from "node:test"
import assert from "node:assert/strict"
import { loggedInUser, watchCreateSignedInUser } from "@/runtime/user"

// Each test hears the events too, so each has its own ids.

const page = new EventTarget()
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

const start = (replies: Response[], onWait: (nth: number) => void = () => {}) => {
	const waits: number[] = []
	const asked: string[] = []

	Object.assign(globalThis, {
		document: Object.assign(page, { readyState: "complete" }),
		// Firefox builds clone what they hand the page into its window.
		window: globalThis,
	})
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		asked.push(String(input instanceof Request ? input.url : input))
		return replies.shift() ?? reply(400, {})
	}) as typeof fetch

	const done = watchCreateSignedInUser(async (ms) => {
		waits.push(ms)
		onWait(waits.length)
	})

	return { done, waits, asked }
}

const robloxAnswers = (json: unknown) =>
	page.dispatchEvent(new CustomEvent("btroblox/content/onFirstAuth", { detail: [json] }))

test("Roblox's own answer is enough, with nothing asked", async () => {
	const { done, asked } = start([], (nth) => nth === 1 && robloxAnswers({ id: 41 }))
	await done

	assert.equal(loggedInUser, 41)
	assert.deepEqual(asked, [])
})

test("with no answer seen, as behind another extension's fetch, we ask once", async () => {
	const { done, asked } = start([reply(200, { id: 42, name: "me", displayName: "Me" })])
	await done

	assert.equal(loggedInUser, 42)
	assert.deepEqual(asked, ["https://users.roblox.com/v1/users/authenticated"])
})

test("errors don't mean signed out, Roblox's answer or ours", async () => {
	const { done, waits, asked } = start(
		[reply(400, {}), reply(200, { id: 43, name: "me", displayName: "Me" })],
		(nth) => nth === 1 && robloxAnswers({ errors: [{ code: 0, message: "Too many requests" }] }),
	)
	await done

	assert.equal(loggedInUser, 43)
	assert.equal(asked.length, 2)
	assert.deepEqual(waits, [3e3, 5e3, 15e3])
})

test("a 401 does", async () => {
	const { done, asked } = start([reply(401, { errors: [{ code: 0 }] })])
	await done

	assert.equal(loggedInUser, -1)
	assert.equal(asked.length, 1)
})
