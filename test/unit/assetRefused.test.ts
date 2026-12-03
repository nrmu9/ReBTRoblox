import { test } from "node:test"
import assert from "node:assert/strict"
import { AssetCache } from "@/engine/AssetCache"

let asked = 0
let status = 403

globalThis.fetch = (async () => {
	asked++
	return new Response("{}", { status })
}) as unknown as typeof fetch

test("a file Roblox refuses is not retried or logged as an error", async () => {
	const errors: unknown[] = []
	const original = console.error
	console.error = (...args: unknown[]) => errors.push(...args)

	try {
		for (const code of [403, 404]) {
			asked = 0
			status = code

			// The extra parameter keeps it out of the batched lookup.
			const url = `https://assetdelivery.roblox.com/v1/asset/?id=${code}&hint=1`
			assert.equal(await AssetCache.loadBuffer(true, url), null)
			assert.equal(asked, 1, String(code))
		}
	} finally {
		console.error = original
	}

	assert.deepEqual(errors, [])
})
