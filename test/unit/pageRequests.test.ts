import { test } from "node:test"
import assert from "node:assert/strict"
import { hijackXHR } from "@/pageWorld/hooks"
import { asRecord } from "@/api/check"

// The hooks wrap the page's fetch once, so every test shares this one.

type Sent = { input: RequestInfo | URL; init: RequestInit | undefined }

const sent: Sent[] = []
const answer = () => new Response(JSON.stringify({ id: 7, list: [1] }))

Object.assign(globalThis, {
	window: globalThis,
	XMLHttpRequest: class {
		open() {}
		send() {}
	},
})

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
	sent.push({ input, init })
	return answer()
}) as typeof fetch

const seen: { method: string; url: string; json: unknown }[] = []

hijackXHR((request) => {
	if (request.url.includes("/watched")) {
		request.onResponse.push((json) => {
			seen.push({ method: request.method, url: request.url, json })
			;(json as { list: number[] }).list.push(2)
		})
	}

	if (request.url.includes("/edited")) {
		request.onRequest.push((request) => {
			request.body = JSON.stringify({ ...asRecord(JSON.parse(String(request.body))), added: true })
		})
	}

	if (request.url.includes("/looked")) {
		request.onRequest.push(() => {})
		request.onResponse.push(() => seen.push({ method: "body", url: request.url, json: request.body }))
	}
})

const ours = globalThis.fetch
/** Every call becomes a Request, as RoSeal's fetch does over ours. */
const roseal = ((...args: Parameters<typeof fetch>) => ours(new Request(...args).clone())) as typeof fetch

const post = (body: unknown): RequestInit => ({
	method: "POST",
	headers: { "content-type": "application/json", "x-csrf-token": "abc" },
	body: JSON.stringify(body),
})

const reset = () => {
	sent.length = 0
	seen.length = 0
}

for (const [name, call] of [
	["the page", ours],
	["an extension that passes Requests on", roseal],
] as const) {
	test(`an answer is read and changed when ${name} calls fetch`, async () => {
		reset()
		const json = await (await call("https://a.test/watched")).json()

		assert.deepEqual(json, { id: 7, list: [1, 2] })
		assert.deepEqual(
			seen.map(({ method, url }) => [method, url]),
			[["GET", "https://a.test/watched"]],
		)
	})

	test(`a body is edited, keeping method and headers, when ${name} calls fetch`, async () => {
		reset()
		await call("https://a.test/edited", post({ a: 1 }))

		const out = new Request(sent[0]!.input, sent[0]!.init)
		assert.equal(sent.length, 1)
		assert.equal(out.method, "POST")
		assert.equal(out.headers.get("x-csrf-token"), "abc")
		assert.equal(out.headers.get("content-type"), "application/json")
		assert.deepEqual(await out.json(), { a: 1, added: true })
	})

	test(`a body only looked at goes out once, as it came, when ${name} calls fetch`, async () => {
		reset()
		await (await call("https://a.test/looked", post({ price: 5 }))).json()

		const out = new Request(sent[0]!.input, sent[0]!.init)
		assert.equal(sent.length, 1)
		assert.equal(await out.text(), '{"price":5}')
		assert.deepEqual(seen, [{ method: "body", url: "https://a.test/looked", json: '{"price":5}' }])
	})
}

test("a Request no hook wants is sent on untouched", async () => {
	reset()
	const request = new Request("https://a.test/other", post({ a: 1 }))
	await ours(request)

	assert.equal(sent[0]?.input, request)
	assert.equal(sent[0]?.init, undefined)
	assert.equal(request.bodyUsed, false)
})

test("a Request whose body was read already is still passed on", async () => {
	reset()
	const request = new Request("https://a.test/looked", post({ a: 1 }))
	await request.text()
	await ours(request)

	assert.equal(sent[0]?.input, request)
})

test("addresses given as URL objects are hooked like strings", async () => {
	reset()
	const url = new URL("https://a.test/watched")
	const json = await (await ours(url)).json()

	assert.equal(sent[0]?.input, "https://a.test/watched")
	assert.deepEqual(json, { id: 7, list: [1, 2] })
	assert.equal(seen.length, 1)
})

test("a URL object no hook wants is sent on as it came", async () => {
	reset()
	const url = new URL("https://a.test/other")
	await ours(url)

	assert.equal(sent[0]?.input, url)
})
