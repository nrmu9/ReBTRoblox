import { test } from "node:test"
import assert from "node:assert/strict"
import { AssetCache } from "@/engine/AssetCache"

const CDN = "https://c0.rbxcdn.com/0123456789abcdef0123456789abcdef"
let downloads = 0
let lookups = 0

globalThis.fetch = (async (input: RequestInfo | URL) => {
	const url = String(input instanceof Request ? input.url : input)

	if (url.startsWith(CDN)) {
		downloads++
		return new Response("not a mesh")
	}

	lookups++
	return Response.json({ locations: [{ location: CDN }], assetTypeId: 4 })
}) as typeof fetch

test("a file that doesn't parse is downloaded once more, then fails without retries", async () => {
	const errors: unknown[] = []
	const original = console.error
	console.error = (...args: unknown[]) => errors.push(...args)
	const started = Date.now()

	try {
		const url = "https://assetdelivery.roblox.com/v1/asset/?id=77&hint=parse"
		assert.equal(await AssetCache.loadMesh(true, url), null)
	} finally {
		console.error = original
	}

	assert.equal(downloads, 2)
	assert.equal(lookups, 1)
	assert.ok(Date.now() - started < 1000)
	assert.equal(errors.length, 1)
	assert.equal((errors[0] as Error).name, "ParseError")
})
