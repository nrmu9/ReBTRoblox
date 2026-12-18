import { test } from "node:test"
import assert from "node:assert/strict"
import { ApiError } from "@/api/request"
import { FIT_TIMEOUT, FIT_TRIES, fitLayered, fitRetryDelay, type FitDeps } from "@/engine/Avatar/layeredFit"

const RENDER_URL = "https://avatar.roblox.com/v1/avatar/render"
const IMAGE_URL = "https://t4.rbxcdn.com/1DAY-Avatar-ABC-Obj"
const OBJ = "g Handle1\nv 0 0 0\n"

const refused = (status: number, headers: Record<string, string> = {}, body: unknown = {}) =>
	new ApiError("status", RENDER_URL, "avatar.render", status, new Headers(headers), JSON.stringify(body))

const s3Denied = () =>
	new Response('<?xml version="1.0" encoding="UTF-8"?><Error><Code>AccessDenied</Code></Error>', {
		status: 403,
		headers: { "content-type": "application/xml" },
	})

/** Fake renderer and CDN on a fake clock. Answers run out to the last one, repeated. */
const fake = (
	/** JSON answers, or an ApiError to refuse with. */
	renders: unknown[],
	files: Record<string, (() => Response | Promise<Response>)[]> = {},
	extra: Partial<FitDeps> = {},
) => {
	let clock = 0
	const calls = { render: 0, variants: [] as number[], files: [] as string[], waits: [] as number[] }
	const nextOf = <T>(list: T[], index: number) => list[Math.min(index, list.length - 1)]

	const deps: FitDeps = {
		render: async (variant) => {
			calls.variants.push(variant)
			const answer = nextOf(renders, calls.render++)
			if (answer instanceof ApiError) {
				throw answer
			}
			return answer
		},
		fetchFile: async (url) => {
			const list = files[url] ?? []
			const seen = calls.files.filter((x) => x === url).length
			calls.files.push(url)
			const make = nextOf(list, seen)
			if (!make) {
				return new Response("", { status: 404 })
			}
			return make()
		},
		objUrl: (hash) => `https://t1.rbxcdn.com/${hash}`,
		wait: async (ms) => {
			calls.waits.push(ms)
			clock += ms
		},
		now: () => clock,
		isCurrent: () => true,
		noteErrors: () => false,
		...extra,
	}

	return { deps, calls }
}

const done = { imageUrl: IMAGE_URL, state: "Completed" }
const goodFiles = () => ({
	[IMAGE_URL]: [() => Response.json({ obj: "1DAY-objhash" })],
	"https://t1.rbxcdn.com/1DAY-objhash": [() => new Response(OBJ)],
})

test("waits double from 2 s up to 30 s, and Retry-After is never cut short", () => {
	assert.deepEqual(
		[1, 2, 3, 4, 5, 9].map((tried) => fitRetryDelay(tried, null)),
		[2e3, 4e3, 8e3, 16e3, 30e3, 30e3],
	)
	assert.equal(fitRetryDelay(1, 5e3), 5e3)
	assert.equal(fitRetryDelay(3, 1e3), 8e3, "the backoff when it is longer")
	assert.equal(fitRetryDelay(1, 45e3), 45e3, "longer than the backoff's cap")
})

test("a Pending render is polled with growing gaps until it is done", async () => {
	const { deps, calls } = fake([{ state: "Pending" }, { state: "Pending" }, done], goodFiles())

	assert.deepEqual(await fitLayered(deps), { kind: "done", hash: "1DAY-objhash", obj: OBJ })
	assert.equal(calls.render, 3)
	assert.deepEqual(calls.waits, [3500, 1500])
})

test("a 429 waits 20 s, or as long as Retry-After says when that is longer", async () => {
	const { deps, calls } = fake(
		[refused(429, { "retry-after": "5" }), refused(429, { "retry-after": "45" }), done],
		goodFiles(),
	)

	assert.equal((await fitLayered(deps)).kind, "done")
	assert.equal(calls.render, 3)
	assert.deepEqual(calls.waits, [20000, 45000])
})

test("a render that keeps failing gives up after FIT_TRIES tries with growing waits", async () => {
	const { deps, calls } = fake([refused(500)])

	assert.deepEqual(await fitLayered(deps), { kind: "failed", reason: "refused" })
	assert.equal(calls.render, FIT_TRIES)
	assert.deepEqual(calls.waits, [2000, 4000, 8000])
})

test("a poll turned away keeps trying for the whole minute the limit lasts", async () => {
	const { deps, calls } = fake(
		[{ state: "Pending" }, refused(429), refused(429), refused(429), done],
		goodFiles(),
	)

	assert.equal((await fitLayered(deps)).kind, "done")
	assert.deepEqual(calls.waits, [3500, 20000, 20000, 20000])
	assert.deepEqual(calls.variants, [0, 0, 0, 0, 0])
})

test("a wait that would pass the time limit gives up at once", async () => {
	const { deps, calls } = fake([refused(429, { "retry-after": String(FIT_TIMEOUT / 1000 + 1) })])

	assert.deepEqual(await fitLayered(deps), { kind: "failed", reason: "rateLimited" })
	assert.equal(calls.render, 1)
	assert.deepEqual(calls.waits, [])
})

test("a render stuck on Pending times out within the time limit", async () => {
	const { deps, calls } = fake([{ state: "Pending" }])

	assert.deepEqual(await fitLayered(deps), { kind: "failed", reason: "timeout" })
	assert.ok(calls.waits.reduce((a, b) => a + b, 0) <= FIT_TIMEOUT)
	assert.ok(calls.render < 30, `polled ${calls.render} times`)
})

test("an XML 403 from the CDN is a failed try, not a JSON error", async () => {
	const { deps, calls } = fake([done], { [IMAGE_URL]: [s3Denied] })

	assert.deepEqual(await fitLayered(deps), { kind: "failed", reason: "badAnswer" })
	assert.equal(calls.render, FIT_TRIES)
})

test("after a broken answer the render is asked for afresh, which can succeed", async () => {
	const files = goodFiles()
	files[IMAGE_URL] = [s3Denied, () => Response.json({ obj: "1DAY-objhash" })]
	const { deps, calls } = fake([done], files)

	assert.equal((await fitLayered(deps)).kind, "done")
	assert.equal(calls.render, 2)
	assert.deepEqual(calls.variants, [0, 1])
	assert.deepEqual(calls.waits, [2000])
})

test("a refused or rate limited try asks for the same render again", async () => {
	const { deps, calls } = fake([refused(429), refused(500), done], goodFiles())

	assert.equal((await fitLayered(deps)).kind, "done")
	assert.deepEqual(calls.variants, [0, 0, 0])
})

test("a body that isn't JSON, or a network error, is a failed try too", async () => {
	const files: Record<string, (() => Response | Promise<Response>)[]> = {
		...goodFiles(),
		[IMAGE_URL]: [
			() => new Response("<html>", { status: 200 }),
			() => Promise.reject(new TypeError("Failed to fetch")),
			() => Response.json({ obj: "1DAY-objhash" }),
		],
	}
	const { deps, calls } = fake([done], files)

	assert.equal((await fitLayered(deps)).kind, "done")
	assert.equal(calls.render, 3)
})

test("an obj file that won't load is a failed try", async () => {
	const files = goodFiles()
	files["https://t1.rbxcdn.com/1DAY-objhash"] = [() => new Response("", { status: 403 })]
	const { deps } = fake([done], files)

	assert.deepEqual(await fitLayered(deps), { kind: "failed", reason: "badAnswer" })
})

test("a render refused for named assets stops so the request can leave them out", async () => {
	const named: unknown[] = []
	const errors = [{ code: 2, field: "InvalidAsset AssetId: 123" }]
	const { deps, calls } = fake(
		[refused(400, {}, { errors })],
		{},
		{
			noteErrors: (list) => (named.push(...list), true),
		},
	)

	assert.deepEqual(await fitLayered(deps), { kind: "invalidAssets" })
	assert.deepEqual(named, errors)
	assert.equal(calls.render, 1)
	assert.deepEqual(calls.waits, [])
})

test("refused assets already known make it an ordinary failed try", async () => {
	const { deps, calls } = fake([refused(400, {}, { errors: [{ code: 2 }] }), done], goodFiles())

	assert.equal((await fitLayered(deps)).kind, "done")
	assert.equal(calls.render, 2)
})

test("a request the avatar moved on from stops without another call", async () => {
	let current = true
	const { deps, calls } = fake([{ state: "Pending" }, done], goodFiles(), {
		isCurrent: () => current,
		wait: async () => {
			current = false
		},
	})

	assert.deepEqual(await fitLayered(deps), { kind: "stale" })
	assert.equal(calls.render, 1)
	assert.deepEqual(calls.files, [])
})

test("an earlier fit's obj is used without a render, and a render replaces it when it's gone", async () => {
	const cached = fake(
		[done],
		{ "https://t1.rbxcdn.com/old": [() => new Response("cached obj")] },
		{ cachedHash: "old" },
	)

	assert.deepEqual(await fitLayered(cached.deps), { kind: "done", hash: "old", obj: "cached obj" })
	assert.equal(cached.calls.render, 0)

	const gone = fake([done], goodFiles(), { cachedHash: "old" })

	assert.deepEqual(await fitLayered(gone.deps), { kind: "done", hash: "1DAY-objhash", obj: OBJ })
	assert.equal(gone.calls.render, 1)
	assert.deepEqual(gone.calls.waits, [])
})
