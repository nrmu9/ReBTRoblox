import { test } from "node:test"
import assert from "node:assert/strict"
import {
	fromChunks,
	itemBytes,
	mergeSynced,
	syncBytes,
	takesSynced,
	toChunks,
} from "@/platform/settings/sync"

const ITEM_QUOTA = 8192

const stored = (pieces: string[]) => Object.fromEntries(pieces.map((piece, i) => [`btrSync:${i}`, piece]))

test("settings are cut into pieces that fit and put back unchanged", () => {
	const text = JSON.stringify({ a: "x".repeat(20000), b: [1, 2, 3] })
	const pieces = toChunks(text)

	assert.ok(pieces.length >= 3)
	for (const [key, piece] of Object.entries(stored(pieces))) {
		assert.ok(itemBytes(key, piece) <= ITEM_QUOTA)
	}
	assert.equal(fromChunks(stored(pieces), pieces.length), text)
})

test("pieces are sized by their escaped bytes, not their length", () => {
	// Settings that hold JSON text are escaped twice.
	const nested = JSON.stringify({
		hidden: JSON.stringify(Array.from({ length: 3000 }, (_, i) => `id${i}`)),
	})
	const text = JSON.stringify({
		"general.hiddenThings": { v: nested },
		"x.label": { v: "<b>é😀</b>".repeat(500) },
	})
	const pieces = toChunks(text)

	for (const [key, piece] of Object.entries(stored(pieces))) {
		const bytes = itemBytes(key, piece)
		assert.ok(bytes <= ITEM_QUOTA, `${key} is ${bytes} bytes`)
		assert.ok(new TextEncoder().encode(key + JSON.stringify(piece)).length <= bytes)
	}

	assert.equal(fromChunks(stored(pieces), pieces.length), text)
})

test("a pair of surrogates is never split between pieces", () => {
	const text = "😀".repeat(5000)
	const pieces = toChunks(text, 1000)

	assert.ok(pieces.length > 1)
	assert.ok(pieces.every((piece) => !/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(piece)))
	assert.equal(pieces.join(""), text)
})

test("the total counts every item with its key", () => {
	assert.equal(syncBytes({ a: "xy", bb: 1 }), 1 + 4 + 2 + 1)
	assert.equal(itemBytes("k", '<"'), 1 + 1 + 6 + 2 + 1)
})

test("empty settings still make one piece", () => {
	assert.deepEqual(toChunks("{}"), ["{}"])
})

test("a missing piece reads as nothing rather than as half the settings", () => {
	assert.equal(fromChunks({ "btrSync:0": '{"a":' }, 2), null)
})

test("a device takes what is synced on its first sync, whatever it saved", () => {
	assert.ok(takesSynced({ format: 3, savedAt: 2000 }, { format: 3, savedAt: 1000 }, false))
	assert.ok(takesSynced(null, { format: 3, savedAt: 1000 }, true))
})

test("after that the newest save wins", () => {
	assert.ok(takesSynced({ format: 3, savedAt: 1000 }, { format: 3, savedAt: 2000 }, true))
	assert.ok(!takesSynced({ format: 3, savedAt: 2000 }, { format: 3, savedAt: 1000 }, true))
	assert.ok(!takesSynced({ format: 3, savedAt: 1000 }, { format: 3, savedAt: 1000 }, true))
})

test("settings in another format are never taken", () => {
	assert.ok(!takesSynced({ format: 3, savedAt: 1000 }, { format: 4, savedAt: 2000 }, false))
})

test("the sync switch stays this device's own", () => {
	const synced = { "general.hideSponsored": { v: true }, "general.syncSettings": { v: false } }

	assert.deepEqual(mergeSynced(synced, undefined), { "general.hideSponsored": { v: true } })
	assert.deepEqual(mergeSynced(synced, { "general.syncSettings": { v: true } }), {
		"general.hideSponsored": { v: true },
		"general.syncSettings": { v: true },
	})
})
