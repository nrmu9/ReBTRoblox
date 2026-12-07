import { test } from "node:test"
import assert from "node:assert/strict"
import { hookedFetch, type PageRequest } from "@/pageWorld/hooks"

interface Sent {
	url: string
	method: string
	body: string
	headers: Headers
}

/** A fetch that records what it was sent and answers with json. */
const fakeFetch = (json: unknown) => {
	const sent: Sent[] = []

	const send = async (...args: unknown[]) => {
		const request = new Request(args[0] as RequestInfo, args[1] as RequestInit | undefined)
		sent.push({
			url: request.url,
			method: request.method,
			body: await request.text(),
			headers: request.headers,
		})
		return new Response(JSON.stringify(json), { headers: { "content-type": "application/json" } })
	}

	return { send, sent }
}

const LIST = "https://friends.roblox.com/v1/users/1/friends"

const moveTo = (url: string, method?: string) => (request: PageRequest) => {
	if (request.url.startsWith(LIST)) {
		request.url = url
		request.method = method ?? request.method
	}
}

test("a string address keeps a hook's new address", async () => {
	const { send, sent } = fakeFetch({})
	await hookedFetch(send, [LIST + "?cursor=x"], [moveTo(LIST + "?cursor=")])
	assert.equal(sent[0]?.url, LIST + "?cursor=")
})

test("a URL object goes through the hooks too", async () => {
	const { send, sent } = fakeFetch({})
	await hookedFetch(send, [new URL(LIST + "?cursor=x")], [moveTo(LIST + "?sortOrder=Desc")])
	assert.equal(sent[0]?.url, LIST + "?sortOrder=Desc")
})

test("a Request keeps its headers, body and method when a hook moves it", async () => {
	const { send, sent } = fakeFetch({})
	const input = new Request(LIST, {
		method: "POST",
		body: '{"a":1}',
		headers: { "x-csrf-token": "t" },
	})

	await hookedFetch(send, [input], [moveTo(LIST + "?limit=50")])

	assert.equal(sent[0]?.url, LIST + "?limit=50")
	assert.equal(sent[0]?.method, "POST")
	assert.equal(sent[0]?.body, '{"a":1}')
	assert.equal(sent[0]?.headers.get("x-csrf-token"), "t")
})

test("a Request's method can change, and a GET drops the body", async () => {
	const { send, sent } = fakeFetch({})
	const input = new Request(LIST, { method: "POST", body: "x" })

	await hookedFetch(send, [input], [moveTo(LIST, "GET")])

	assert.equal(sent[0]?.method, "GET")
	assert.equal(sent[0]?.body, "")
})

test("a call no hook wants goes out untouched", async () => {
	const { send, sent } = fakeFetch({})
	const init = { method: "PATCH", body: "b" }
	let passed: unknown[] = []

	await hookedFetch((...args) => ((passed = args), send(...args)), ["https://example.com/", init], [])

	assert.equal(passed[1], init)
	assert.equal(sent[0]?.body, "b")
})

test("handlers edit the answer once, even when the page reads a clone too", async () => {
	const { send } = fakeFetch({ data: [1] })
	let runs = 0

	const res = await hookedFetch(
		send,
		[LIST],
		[
			(request) =>
				request.onResponse.push((json) => {
					runs++
					;(json as { data: number[] }).data.push(2)
				}),
		],
	)

	const copy = res.clone()
	const [a, b] = await Promise.all([res.json(), copy.json()])

	assert.equal(runs, 1)
	assert.deepEqual(a, { data: [1, 2] })
	assert.deepEqual(b, { data: [1, 2] })
	assert.ok(a !== b)
})

test("a handler's promise holds the page's read until it settles", async () => {
	const { send } = fakeFetch({ order: [] })
	let release = () => {}
	const gate = new Promise<void>((resolve) => (release = resolve))

	const res = await hookedFetch(
		send,
		[LIST],
		[
			(request) =>
				request.onResponse.push((json) =>
					gate.then(() => {
						;(json as { order: number[] }).order.push(1)
					}),
				),
		],
	)

	const read = res.json()
	release()
	assert.deepEqual(await read, { order: [1] })
})

test("readers leave the text as Roblox sent it", async () => {
	const send = async () => new Response('{ "a" : 1 }')
	let seen: unknown

	const res = await hookedFetch(send, [LIST], [(request) => request.onRead.push((json) => (seen = json))])

	assert.equal(await res.text(), '{ "a" : 1 }')
	assert.deepEqual(seen, { a: 1 })
})

test("an answer that isn't JSON still fails the page's json() as before", async () => {
	const send = async () => new Response("<html>")
	const res = await hookedFetch(send, [LIST], [(request) => request.onResponse.push(() => {})])

	await assert.rejects(res.json())
})
