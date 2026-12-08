import { test } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { api, ApiError, callApi, orNull, type ParamsOf, type ResultOf } from "@/api"
import { csrfStore } from "@/api/csrf"
import { defineEndpoint, endpointRequest } from "@/api/endpoint"
import { blockedWrites } from "@/api/guard"
import { createClient, withQuery } from "@/api/request"
import { toBadgeId, toUserId } from "@/api/ids"

interface Call {
	url: string
	method: string
	token: string | null
	body: unknown
}

type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | "network"

const fakeFetch = (answers: Answer[]) => {
	const calls: Call[] = []

	const fetchImpl = (async (url: string, init: RequestInit) => {
		const headers = new Headers(init.headers)
		calls.push({
			url,
			method: init.method ?? "GET",
			token: headers.get("x-csrf-token"),
			body: init.body ? JSON.parse(String(init.body)) : null,
		})

		const answer = answers.shift()

		if (!answer) {
			throw new Error(`unexpected request to ${url}`)
		}

		if (answer === "network") {
			throw new TypeError("Failed to fetch")
		}

		const text = answer.body === undefined ? "" : JSON.stringify(answer.body)
		return new Response(text, { status: answer.status, headers: answer.headers ?? {} })
	}) as typeof fetch

	return { calls, fetchImpl }
}

const clientWith = (answers: Answer[], { blocked = false, token = "old" } = {}) => {
	const fake = fakeFetch(answers)
	const client = createClient({
		fetch: () => fake.fetchImpl,
		csrf: csrfStore(() => token),
		blocked: async () => blocked,
		retryGap: 0,
	})
	return { ...fake, client }
}

const failure = async (answer: Promise<unknown>): Promise<ApiError> => {
	try {
		await answer
	} catch (err) {
		if (err instanceof ApiError) {
			return err
		}
		throw err
	}
	throw new Error("expected the request to fail")
}

const unfriend = defineEndpoint({
	method: "POST",
	write: true,
	what: "unfriend someone",
	url: (p: { userId: number }) => `https://friends.roblox.com/v1/users/${p.userId}/unfriend`,
	parse: () => true as const,
})

const lookup = defineEndpoint({
	method: "POST",
	write: false,
	url: () => "https://users.roblox.com/v1/users",
	body: (p: { userIds: number[] }) => ({ userIds: p.userIds }),
	parse: (json) => {
		const data = (json as { data?: unknown } | null)?.data
		return Array.isArray(data) ? data : null
	},
})

type Client = ReturnType<typeof clientWith>["client"]

const sendUnfriend = (client: Client, userId: number) =>
	client.request(endpointRequest("friends.unfriend", unfriend, { userId }), unfriend.parse)

const sendLookup = (client: Client) =>
	client.request(endpointRequest("users.byIds", lookup, { userIds: [1] }), lookup.parse)

test("a refused CSRF token is swapped for the one Roblox hands back, once, and kept", async () => {
	const { calls, client } = clientWith([
		{ status: 403, headers: { "x-csrf-token": "new" } },
		{ status: 200, body: {} },
		{ status: 200, body: {} },
	])

	await sendUnfriend(client, 1)
	await sendUnfriend(client, 2)

	assert.deepEqual(
		calls.map((call) => call.token),
		["old", "new", "new"],
	)
})

test("a second refusal is the answer, not another retry", async () => {
	const { calls, client } = clientWith([
		{ status: 403, headers: { "x-csrf-token": "a" } },
		{ status: 403, headers: { "x-csrf-token": "b" } },
	])

	const err = await failure(sendUnfriend(client, 1))

	assert.equal(err.kind, "status")
	assert.equal(err.status, 403)
	assert.equal(calls.length, 2)
})

test("GETs never carry the token, writes and lookups do", async () => {
	const { calls, client } = clientWith([
		{ status: 200, body: {} },
		{ status: 200, body: { data: [] } },
	])

	await client.request({ url: "https://users.roblox.com/v1/users/1" })
	await sendLookup(client)

	assert.deepEqual(
		calls.map((call) => [call.method, call.token]),
		[
			["GET", null],
			["POST", "old"],
		],
	)
	assert.deepEqual(calls[1]?.body, { userIds: [1] })
})

test("a GET that failed on the way is tried again; a refused GET or a write never is", async () => {
	const get = clientWith([{ status: 503 }, "network", { status: 200, body: { ok: 1 } }])
	assert.deepEqual(await get.client.request({ url: "https://games.roblox.com/v1/games", retries: 2 }), {
		ok: 1,
	})
	assert.equal(get.calls.length, 3)

	const refused = clientWith([{ status: 400 }])
	assert.equal(
		(await failure(refused.client.request({ url: "https://games.roblox.com/v1/games" }))).status,
		400,
	)
	assert.equal(refused.calls.length, 1)

	const write = clientWith([{ status: 503 }])
	assert.equal((await failure(sendUnfriend(write.client, 1))).status, 503)
	assert.equal(write.calls.length, 1)
})

test("with the guard on, a write throws before anything is sent; lookups still go", async () => {
	const { calls, client } = clientWith([{ status: 200, body: { data: [] } }], { blocked: true })
	const before = blockedWrites.length

	const err = await failure(sendUnfriend(client, 7))

	assert.equal(err.kind, "blocked")
	assert.equal(err.endpoint, "friends.unfriend")
	assert.equal(blockedWrites.length, before + 1)
	assert.equal(blockedWrites.at(-1)?.endpoint, "friends.unfriend")

	const raw = await failure(
		client.send({ url: "https://friends.roblox.com/v1/users/7/unfollow", method: "POST" }),
	)
	assert.equal(raw.kind, "blocked", "a write outside the registry too")

	assert.deepEqual(await sendLookup(client), [])
	assert.equal(calls.length, 1)
})

test("BTR_BLOCK_WRITES stops api writes in this world", async () => {
	let sent = 0
	globalThis.fetch = (async () => {
		sent++
		return new Response("{}")
	}) as typeof fetch
	globalThis.BTR_BLOCK_WRITES = true

	try {
		assert.equal((await failure(api.friends.unfriend({ userId: toUserId(5) }))).kind, "blocked")
		assert.equal(await orNull(api.inventory?.deleteBadge({ badgeId: toBadgeId(3) })), null)
		assert.equal(sent, 0)
	} finally {
		globalThis.BTR_BLOCK_WRITES = undefined
	}
})

test("answers that aren't what was expected fail as invalid", async () => {
	const { client } = clientWith([{ status: 200, body: { nope: true } }])
	assert.equal((await failure(sendLookup(client))).kind, "invalid")

	globalThis.fetch = (async () => new Response("<html>")) as typeof fetch
	assert.equal((await failure(callApi("users.byId", { userId: toUserId(1) }))).kind, "invalid")
})

test("a refusal keeps its status, Roblox's error code and a challenge", async () => {
	const { client } = clientWith([
		{
			status: 403,
			body: { errors: [{ code: 8, message: "Challenge is required" }] },
			headers: { "rblx-challenge-id": "x" },
		},
	])

	const err = await failure(client.request({ url: "https://friends.roblox.com/v1/x", method: "POST" }))

	assert.equal(err.status, 403)
	assert.equal(err.code, 8)
	assert.equal(err.challenged, true)
})

test("typed endpoints keep what passes their check and drop the rest", async () => {
	globalThis.fetch = (async () =>
		new Response(
			JSON.stringify({
				data: [{ id: 1, name: "a", displayName: "A" }, { id: "bad" }, { id: 2, name: "b" }],
			}),
		)) as typeof fetch

	const users = await api.users.byIds({ userIds: [toUserId(1), toUserId(2)] })
	assert.deepEqual(
		users.map((user) => [user.id, user.displayName, user.hasVerifiedBadge]),
		[
			[1, "A", false],
			[2, "b", false],
		],
	)
})

test("queries repeat array keys and skip empty values", () => {
	assert.equal(
		withQuery("https://x.roblox.com/a", { ids: [1, 2], cursor: null, size: "48x48" }),
		"https://x.roblox.com/a?ids=1&ids=2&size=48x48",
	)
	assert.equal(withQuery("https://x.roblox.com/a?b=1", { c: true }), "https://x.roblox.com/a?b=1&c=true")
})

test("endpoint names and params are checked by the compiler", () => {
	const typed: ResultOf<"users.byIds"> = []
	const params: ParamsOf<"friends.unfriend"> = { userId: toUserId(1) }
	assert.ok(typed && params)

	// Never run: each line is a typo that must not build.
	const typos = () => {
		// @ts-expect-error not an endpoint
		void callApi("users.byIdz", { userIds: [1] })
		// @ts-expect-error wrong param name
		void api.users.byIds({ ids: [1] })
		// @ts-expect-error wrong param type
		void api.friends.unfriend({ userId: "1" })
		// @ts-expect-error a write needs its description
		defineEndpoint({ method: "DELETE", write: true, url: () => "", parse: () => true })
		// @ts-expect-error a POST must say whether it writes
		defineEndpoint({ method: "POST", url: () => "", body: () => ({}), parse: () => true })
		// @ts-expect-error not a thumbnail kind
		void api.thumbnails.of({ kind: "users/avatars", ids: [1], size: "48x48" })
	}
	assert.equal(typeof typos, "function")
})

// Last, as it wraps this file's fetch for good.
test("a raw write that skips the client is stopped by the fetch wrapper when the guard is on", async () => {
	let sent = 0
	globalThis.fetch = (async () => {
		sent++
		return new Response("{}")
	}) as typeof fetch

	const { installRateLimit } = await import("@/platform/rateLimit")
	installRateLimit()
	globalThis.BTR_BLOCK_WRITES = true

	try {
		let refused = false
		await fetch("https://friends.roblox.com/v1/users/1/unfriend", { method: "POST" }).catch(() => {
			refused = true
		})
		assert.ok(refused)
		assert.equal(sent, 0)

		await fetch("https://users.roblox.com/v1/users/1")
		await fetch("https://example.com/", { method: "POST" })
		assert.equal(sent, 2, "reads and other sites pass")
	} finally {
		globalThis.BTR_BLOCK_WRITES = undefined
	}
})

test("source code reads endpoints only through calls, which load their group", () => {
	const readers = readdirSync("src", { recursive: true })
		.map((file) => file.replaceAll("\\", "/"))
		.filter((file) => file.endsWith(".ts") && readFileSync(`src/${file}`, "utf8").includes("endpointOf("))

	assert.deepEqual(readers, ["api/index.ts"])
})
