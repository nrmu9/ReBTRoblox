import { test } from "node:test"
import assert from "node:assert/strict"
import { allPages, chunks, cursorParam, friendIdsOf, getPresences, inBatches } from "@/rbx/requests"

/** A fetch that answers each address from `pages`, and records what was asked. */
const fakeFetch = (pages: Record<string, unknown>) => {
	const asked: string[] = []

	globalThis.fetch = (async (url: string) => {
		asked.push(url)
		const json = pages[url]

		return json === undefined
			? { ok: false, json: async () => null }
			: { ok: true, json: async () => json }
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

test("every page of a list is read, following its cursor", async () => {
	const url = (cursor: string) => `https://x.roblox.com/list?limit=2${cursorParam(cursor)}`

	fakeFetch({
		[url("")]: { data: [1, 2], nextPageCursor: "b c" },
		[url("b c")]: { data: [3], nextPageCursor: null },
	})

	assert.deepEqual(await allPages(url), [1, 2, 3])
})

test("a list with a page that failed is null, not shorter", async () => {
	const url = (cursor: string) => `https://x.roblox.com/list${cursorParam(cursor)}`

	fakeFetch({ [url("")]: { data: [1, 2], nextPageCursor: "next" } })

	assert.equal(await allPages(url), null)
})

test("a list stops at the most pages it may read", async () => {
	const url = (cursor: string) => `https://x.roblox.com/list?page=${cursor}`
	const asked = fakeFetch({
		[url("")]: { data: [1], nextPageCursor: "2" },
		[url("2")]: { data: [2], nextPageCursor: "3" },
		[url("3")]: { data: [3], nextPageCursor: null },
	})

	assert.deepEqual(await allPages(url, { maxPages: 2 }), [1, 2])
	assert.equal(asked.length, 2)
})

test("friends are read from the friends list's own keys", async () => {
	const base = "https://friends.roblox.com/v1/users/7/friends/find?limit=50"

	fakeFetch({
		[base]: { PageItems: [{ id: 1 }, { id: 2 }], NextCursor: "n" },
		[`${base}&cursor=n`]: { PageItems: [{ id: 3 }], NextCursor: null },
	})

	assert.deepEqual(await friendIdsOf(7), [1, 2, 3])
})

test("presence is asked fifty people at a time", async () => {
	const sizes: number[] = []

	globalThis.fetch = (async (_url: string, init: RequestInit) => {
		const { userIds } = JSON.parse(String(init.body))
		sizes.push(userIds.length)

		return {
			ok: true,
			json: async () => ({
				userPresences: userIds.map((userId: number) => ({ userId, userPresenceType: 1 })),
			}),
		}
	}) as unknown as typeof fetch

	const presences = await getPresences(Array.from({ length: 120 }, (_, i) => i + 1))

	assert.deepEqual(sizes, [50, 50, 20])
	assert.equal(presences.length, 120)
})
