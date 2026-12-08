import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { Batcher, type BatcherOptions } from "@/api/cache/batcher"
import { thumbnails } from "@/api/cache/thumbnails"
import { games } from "@/api/cache/games"
import { ownFriends } from "@/api/cache/friends"
import type { ThumbRequest } from "@/api/cache"

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

/** Mocked setTimeout and Date, moved a millisecond at a time with promises settled in between. */
const fakeClock = (t: TestContext) => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 })

	return async (ms: number) => {
		for (let i = 0; i < ms; i++) {
			t.mock.timers.tick(1)
			await settle()
		}
	}
}

/** What a promise has answered so far. Awaiting one under a fake clock would hang if it never does. */
const answerOf = <T>(promise: Promise<T>) => {
	const seen: { value?: T } = {}
	void promise.then((value) => (seen.value = value))
	return seen
}

/** A batcher of squares, recording each request's keys. */
const squares = (options: Partial<BatcherOptions<number, number>> = {}) => {
	const requests: number[][] = []
	let clock = 0
	let failNext = false

	const batcher = new Batcher<number, number>({
		max: 3,
		ttl: 1000,
		wait: 1,
		key: String,
		now: () => clock,
		load: async (keys) => {
			requests.push(keys)
			await tick(1)
			if (failNext) {
				failNext = false
				throw new Error("failed")
			}
			return new Map(keys.filter((key) => key >= 0).map((key) => [String(key), key * key]))
		},
		...options,
	})

	return {
		batcher,
		requests,
		advance: (ms: number) => (clock += ms),
		failNext: () => (failNext = true),
	}
}

test("asks made together go in batches of at most max", async () => {
	const { batcher, requests } = squares()
	const answers = await Promise.all([1, 2, 3, 4, 5].map((n) => batcher.get(n)))

	assert.deepEqual(answers, [1, 4, 9, 16, 25])
	assert.deepEqual(requests, [
		[1, 2, 3],
		[4, 5],
	])
})

test("identical asks share one request, and answers are kept until the ttl", async () => {
	const { batcher, requests, advance } = squares()

	assert.deepEqual(await Promise.all([batcher.get(2), batcher.get(2)]), [4, 4])
	assert.equal(await batcher.get(2), 4)
	assert.equal(batcher.peek(2), 4)
	assert.equal(requests.length, 1)

	advance(1001)
	assert.equal(batcher.peek(2), undefined)
	assert.equal(await batcher.get(2), 4)
	assert.equal(requests.length, 2)
})

test("fresh skips a kept answer", async () => {
	const { batcher, requests } = squares()

	await batcher.get(3)
	await batcher.get(3, { fresh: true })
	assert.equal(requests.length, 2)
})

test("failures and missing answers are null and not kept", async () => {
	const { batcher, requests, failNext } = squares()

	failNext()
	assert.equal(await batcher.get(2), null)
	assert.equal(await batcher.get(2), 4)
	assert.equal(await batcher.get(-1), null)
	assert.equal(await batcher.get(-1), null)
	assert.equal(requests.length, 4)
})

test("answers keep turns away are passed on but not kept", async () => {
	const { batcher, requests } = squares({ keep: (value) => value > 10 })

	assert.equal(await batcher.get(2), 4)
	assert.equal(await batcher.get(2), 4)
	assert.equal(await batcher.get(5), 25)
	assert.equal(await batcher.get(5), 25)
	assert.equal(requests.length, 3)
})

test("getMany answers by key and leaves out what wasn't found", async () => {
	const { batcher } = squares()
	const found = await batcher.getMany([1, -1, 2])
	assert.deepEqual(
		[...found],
		[
			["1", 1],
			["2", 4],
		],
	)
})

test("an aborted caller gets null and the batch still goes for the others", async () => {
	const { batcher, requests } = squares()
	const abort = new AbortController()

	const mine = batcher.get(2, { signal: abort.signal })
	const theirs = batcher.get(2)
	abort.abort()

	assert.equal(await mine, null)
	assert.equal(await theirs, 4)
	assert.deepEqual(requests, [[2]])
})

test("a key nobody waits for any more is left out of its batch", async () => {
	const { batcher, requests } = squares()
	const abort = new AbortController()

	const dropped = batcher.get(7, { signal: abort.signal })
	const kept = batcher.get(8)
	abort.abort()

	assert.equal(await dropped, null)
	assert.equal(await kept, 64)
	assert.deepEqual(requests, [[8]])
})

test("aborting after the request went out doesn't cancel it", async (t) => {
	const advance = fakeClock(t)
	const { batcher, requests } = squares()
	const abort = new AbortController()

	const mine = answerOf(batcher.get(4, { signal: abort.signal }))
	await advance(1)
	assert.equal(requests.length, 1)
	assert.ok(!("value" in mine), "still on its way")
	abort.abort()
	await settle()
	assert.equal(mine.value, null)

	const again = answerOf(batcher.get(4))
	await advance(1)
	assert.equal(again.value, 16)
	assert.equal(requests.length, 1)
})

test("an already aborted signal asks nothing", async () => {
	const { batcher, requests } = squares()
	const abort = new AbortController()
	abort.abort()

	assert.equal(await batcher.get(1, { signal: abort.signal }), null)
	await tick()
	assert.equal(requests.length, 0)
})

test("set answers waiting callers and is kept", async () => {
	const { batcher, requests } = squares()

	const waiting = batcher.get(6)
	batcher.set(6, 99)
	assert.equal(await waiting, 99)
	assert.equal(await batcher.get(6), 99)
	await tick()
	assert.equal(requests.length, 0)
})

test("forget drops a kept answer", async () => {
	const { batcher, requests } = squares()

	await batcher.get(2)
	batcher.forget(2)
	await batcher.get(2)
	assert.equal(requests.length, 2)
})

test("answers asked again are retried a few times, then passed on", async () => {
	let calls = 0
	const batcher = new Batcher<number, string>({
		max: 10,
		ttl: 1000,
		wait: 1,
		key: String,
		load: async (keys) => {
			calls++
			return new Map(keys.map((key) => [String(key), key === 1 && calls < 3 ? "pending" : "done"]))
		},
		again: { when: (value) => value === "pending", tries: 4, wait: 1 },
	})

	assert.deepEqual(await Promise.all([batcher.get(1), batcher.get(2)]), ["done", "done"])
	assert.equal(calls, 3)
})

test("thumbnail kinds and sizes are typed", () => {
	// @ts-expect-error the batch endpoint spells it AvatarHeadShot
	assert.equal(thumbnails.peek({ type: "AvatarHeadshot", id: 1, size: "48x48" }), null)
	// @ts-expect-error not a size
	assert.equal(thumbnails.peek({ type: "Asset", id: 1, size: "large" }), null)
})

// The thumbnails service, over a faked thumbnails batch endpoint.

interface Asked {
	requestId: string
	targetId: number
	type: string
	size: string
}

const fakeThumbnails = (answer: (request: Asked, call: number) => { state: string; imageUrl: string }) => {
	const bodies: Asked[][] = []
	const original = globalThis.fetch

	globalThis.fetch = (async (url: string, init: RequestInit) => {
		assert.equal(url, "https://thumbnails.roblox.com/v1/batch")
		const body = JSON.parse(String(init.body)) as Asked[]
		bodies.push(body)
		const data = body.map((request) =>
			Object.assign(answer(request, bodies.length), {
				requestId: request.requestId,
				targetId: request.targetId,
			}),
		)
		return new Response(JSON.stringify({ data }), { status: 200 })
	}) as typeof fetch

	return { bodies, restore: () => (globalThis.fetch = original) }
}

test("thumbnails of every kind asked together go in one batch request", async () => {
	const fake = fakeThumbnails((request) => ({ state: "Completed", imageUrl: `img/${request.requestId}` }))

	try {
		const [heads, icon] = await Promise.all([
			thumbnails.getMany("AvatarHeadShot", [11, 12, 11], "48x48"),
			thumbnails.get({ type: "GameIcon", id: 13, size: "150x150", format: "Webp" }),
		])

		assert.equal(fake.bodies.length, 1)
		assert.deepEqual(
			fake.bodies[0]?.map((request) => [request.type, request.targetId, request.size]),
			[
				["AvatarHeadShot", 11, "48x48"],
				["AvatarHeadShot", 12, "48x48"],
				["GameIcon", 13, "150x150"],
			],
		)
		assert.equal(heads.size, 2)
		assert.ok(icon?.startsWith("img/13:GameIcon"))

		// Kept: asking again sends nothing.
		await thumbnails.get({ type: "AvatarHeadShot", id: 11, size: "48x48" })
		assert.equal(fake.bodies.length, 1)
	} finally {
		fake.restore()
	}
})

test("pending thumbnails are asked again; blocked ones are passed on but never kept", async () => {
	const fake = fakeThumbnails((request, call) =>
		request.targetId === 21 && call === 1
			? { state: "Pending", imageUrl: "" }
			: request.targetId === 22
				? { state: "Blocked", imageUrl: "img/blocked" }
				: { state: "Completed", imageUrl: "img/ready" },
	)
	const pending: ThumbRequest = { type: "Asset", id: 21, size: "150x150" }
	const blocked: ThumbRequest = { type: "Asset", id: 22, size: "150x150" }

	try {
		const [ready, none, raw] = await Promise.all([
			thumbnails.get(pending),
			thumbnails.get(blocked),
			thumbnails.lookup(blocked),
		])

		assert.equal(ready, "img/ready")
		assert.equal(none, null)
		assert.equal(raw?.state, "Blocked")
		assert.equal(fake.bodies.length, 2)
		assert.deepEqual(
			fake.bodies[1]?.map((request) => request.targetId),
			[21],
		)

		assert.equal(thumbnails.peek(pending), "img/ready")
		assert.equal(thumbnails.peek(blocked), null)
	} finally {
		fake.restore()
	}
})

test("a game asked for alone is asked with a companion, which isn't returned", async () => {
	const asked: string[] = []
	const original = globalThis.fetch

	globalThis.fetch = (async (url: string) => {
		asked.push(url)
		const ids = new URL(url).searchParams.get("universeIds")!.split(",").map(Number)
		const data = ids.map((id) => ({ id, rootPlaceId: id * 10, name: `game ${id}` }))
		return new Response(JSON.stringify({ data }), { status: 200 })
	}) as typeof fetch

	try {
		assert.equal((await games.get(5))?.name, "game 5")
		assert.deepEqual(asked, ["https://games.roblox.com/v1/games?universeIds=5%2C1818"])
		assert.equal(games.peek(1818), undefined)
	} finally {
		globalThis.fetch = original
	}
})

test("an empty friends list isn't shared across tabs, and a shared empty one is asked again", async () => {
	const stored = new Map<string, string>()
	const asked: number[] = []
	const friendsOf: Record<number, number[]> = { 31: [], 32: [7, 8] }
	const original = globalThis.fetch

	Object.assign(globalThis, {
		localStorage: {
			getItem: (key: string) => stored.get(key) ?? null,
			setItem: (key: string, value: string) => void stored.set(key, value),
			removeItem: (key: string) => void stored.delete(key),
		},
	})
	globalThis.fetch = (async (url: string) => {
		const userId = Number(/users\/(\d+)\/friends\/find/.exec(url)?.[1])
		asked.push(userId)
		const PageItems = (friendsOf[userId] ?? []).map((id) => ({ id }))
		return new Response(JSON.stringify({ PageItems, NextCursor: null }), { status: 200 })
	}) as typeof fetch

	try {
		assert.deepEqual(await ownFriends.ids(31), [])
		assert.equal(stored.has("ReBTRoblox:friendIds-31"), false)

		// One left by an older version, or another tab, before the friends list grew.
		stored.set("ReBTRoblox:friendIds-32", `expires=${Date.now() + 60e3};[]`)
		assert.deepEqual(await ownFriends.ids(32), [7, 8])
		assert.deepEqual(asked, [31, 32])
		assert.ok(stored.get("ReBTRoblox:friendIds-32")?.endsWith(";[7,8]"))
	} finally {
		globalThis.fetch = original
		Reflect.deleteProperty(globalThis, "localStorage")
	}
})

test("batches go one after another, or a few at once where asked for", async () => {
	const most = async (atOnce?: number) => {
		let running = 0
		let highest = 0
		const sizes: number[] = []
		const batcher = new Batcher<number, number>({
			max: 10,
			ttl: 1000,
			key: String,
			...(atOnce !== undefined && { atOnce }),
			load: async (keys) => {
				highest = Math.max(highest, ++running)
				sizes.push(keys.length)
				await new Promise((resolve) => setTimeout(resolve, 5))
				running--
				return new Map(keys.map((key) => [String(key), key * 2]))
			},
		})
		const answers = await batcher.getMany(Array.from({ length: 45 }, (_, i) => i))

		assert.equal(answers.size, 45)
		assert.equal(answers.get("44"), 88)
		assert.deepEqual(sizes, [10, 10, 10, 10, 5])
		return highest
	}

	assert.equal(await most(), 1)
	assert.equal(await most(3), 3)
})

/** Key 1 answers Pending once. */
const pendingOnce = (wait: number, retryWait: number) => {
	const requests: { keys: number[]; at: number }[] = []
	const start = Date.now()
	let pendingLeft = 1

	const batcher = new Batcher<number, string>({
		max: 10,
		ttl: 1000,
		wait,
		key: String,
		load: async (keys) => {
			requests.push({ keys, at: Date.now() - start })
			return new Map(
				keys.map((key) => [String(key), key === 1 && pendingLeft-- > 0 ? "pending" : `done ${key}`]),
			)
		},
		again: { when: (value) => value === "pending", tries: 4, wait: retryWait },
	})

	return { batcher, requests }
}

test("a retry waits its own time, even when a fresh ask's batch goes first", async (t) => {
	const advance = fakeClock(t)
	const { batcher, requests } = pendingOnce(1, 150)
	const first = answerOf(batcher.get(1))

	await advance(20)
	const second = answerOf(batcher.get(2))
	await advance(1)
	assert.equal(second.value, "done 2")
	assert.equal(requests.length, 2)

	await advance(150)
	assert.equal(first.value, "done 1")
	assert.deepEqual(
		requests.map((request) => request.keys),
		[[1], [2], [1]],
	)
	assert.ok((requests[2]?.at ?? 0) >= 150, `asked again after ${requests[2]?.at}ms`)
})

test("a fresh ask isn't held back by a retry waiting in its group", async (t) => {
	const advance = fakeClock(t)
	const { batcher, requests } = pendingOnce(1, 300)
	const first = answerOf(batcher.get(1))

	await advance(20)
	const second = answerOf(batcher.get(2))
	await advance(1)
	assert.equal(second.value, "done 2", "the fresh ask went at once")

	await advance(300)
	assert.equal(first.value, "done 1")
	assert.equal(requests.length, 3)
})

test("answers past their time are dropped from memory, not only hidden", async () => {
	const { batcher, advance } = squares()
	const entries = () => (Reflect.get(batcher, "entries") as Map<string, unknown>).size

	await batcher.getMany([1, 2, 3])
	assert.equal(entries(), 3)

	advance(1001)
	await batcher.get(4)
	assert.equal(entries(), 1)
})
