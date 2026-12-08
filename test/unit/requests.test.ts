import { test } from "node:test"
import assert from "node:assert/strict"
import { ApiError, pages } from "@/api"
import { chunks, friendIdsOf, getPresences, inBatches } from "@/api/helpers"
import { arrayOf, field, num } from "@/api/check"
import { toUserId } from "@/api/ids"

const fakeFetch = (pages: Record<string, unknown>) => {
	const asked: string[] = []

	globalThis.fetch = (async (url: string) => {
		asked.push(url)
		const json = pages[url]

		return json === undefined ? new Response("", { status: 404 }) : new Response(JSON.stringify(json))
	}) as unknown as typeof fetch

	return asked
}

test("ids are split in order into batches of at most the size", () => {
	assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
	assert.deepEqual(chunks([], 50), [])
})

test("batches are asked one after another, and a failed one adds nothing", async () => {
	let running = 0
	let most = 0

	const results = await inBatches([1, 2, 3, 4, 5], 2, async (batch) => {
		most = Math.max(most, ++running)
		await Promise.resolve()
		running--
		return batch[0] === 3 ? null : batch.map((id) => id * 10)
	})

	assert.equal(most, 1)
	assert.deepEqual(results, [10, 20, 50])
})

type Params = { cursor?: string }

/** A paged call answering from a list of pages by cursor. A missing one fails like a refused request. */
const pagedCall = (byCursor: Record<string, { items: number[]; next: string }>) => {
	const asked: Params[] = []

	const call = async (params: Params) => {
		asked.push(params)
		const page = byCursor[params.cursor ?? ""]

		if (!page) {
			throw new ApiError("status", "https://x.roblox.com/list", null, 404)
		}

		return page
	}

	return { asked, call }
}

test("every page of a list is read, following its cursor, the first without one", async () => {
	const { asked, call } = pagedCall({
		"": { items: [1, 2], next: "b c" },
		"b c": { items: [3], next: "" },
	})

	assert.deepEqual(await pages(call, {}), [1, 2, 3])
	assert.deepEqual(asked, [{}, { cursor: "b c" }])
})

test("a list with a page that failed is null, not shorter", async () => {
	const { call } = pagedCall({ "": { items: [1, 2], next: "next" } })

	assert.equal(await pages(call, {}), null)
})

test("a list stops at the most pages it may read, and at a cursor that repeats", async () => {
	const { asked, call } = pagedCall({
		"": { items: [1], next: "2" },
		"2": { items: [2], next: "3" },
		"3": { items: [3], next: "3" },
	})
	const read: number[] = []

	assert.deepEqual(await pages(call, {}, { maxPages: 2, onPage: (count) => read.push(count) }), [1, 2])
	assert.equal(asked.length, 2)
	assert.deepEqual(read, [0, 1])
	assert.deepEqual(await pages(call, {}), [1, 2, 3])
})

test("a list stops at any cursor it has seen before, not only the last", async () => {
	const { asked, call } = pagedCall({
		"": { items: [1], next: "a" },
		a: { items: [2], next: "b" },
		b: { items: [3], next: "a" },
	})

	assert.deepEqual(await pages(call, {}), [1, 2, 3])
	assert.equal(asked.length, 3)
})

test("friends are read from the friends list's own keys", async () => {
	const base = "https://friends.roblox.com/v1/users/7/friends/find?limit=50"

	fakeFetch({
		[base]: { PageItems: [{ id: 1 }, { id: 2 }], NextCursor: "n" },
		[`${base}&cursor=n`]: { PageItems: [{ id: 3 }], NextCursor: null },
	})

	assert.deepEqual(await friendIdsOf(toUserId(7)), [1, 2, 3])
})

test("presence is asked fifty people at a time", async () => {
	const sizes: number[] = []

	globalThis.fetch = (async (_url: string, init: RequestInit) => {
		const userIds = arrayOf(field(JSON.parse(String(init.body)), "userIds"), num) ?? []
		sizes.push(userIds.length)

		return new Response(
			JSON.stringify({
				userPresences: userIds.map((userId: number) => ({ userId, userPresenceType: 1 })),
			}),
		)
	}) as unknown as typeof fetch

	const presences = await getPresences(Array.from({ length: 120 }, (_, i) => toUserId(i + 1)))

	assert.deepEqual(sizes, [50, 50, 20])
	assert.equal(presences.length, 120)
})
