import { test } from "node:test"
import assert from "node:assert/strict"
import { putRecent, readRecent } from "@/util/recent"

const isNumber = (value: unknown): value is number => typeof value === "number"

test("the newest entries are kept, not the highest ids", () => {
	const map = readRecent<number>([], isNumber)
	putRecent(
		map,
		[
			["900", 1],
			["800", 2],
		],
		2,
	)
	const kept = putRecent(map, [["5", 3]], 2)

	assert.deepEqual(kept, [
		["800", 2],
		["5", 3],
	])
})

test("setting an id again makes it the newest", () => {
	const map = readRecent<number>(
		[
			["1", 1],
			["2", 2],
			["3", 3],
		],
		isNumber,
	)
	putRecent(map, [["1", 10]], 3)
	const kept = putRecent(map, [["4", 4]], 3)

	assert.deepEqual(kept, [
		["3", 3],
		["1", 10],
		["4", 4],
	])
})

test("the older object form and bad entries are read safely", () => {
	assert.deepEqual(
		[...readRecent({ 7: 1, 3: "x", 5: 2 }, isNumber)],
		[
			["5", 2],
			["7", 1],
		],
	)
	assert.deepEqual([...readRecent(null, isNumber)], [])
	assert.deepEqual([...readRecent([["1"], 2, ["3", 3]], isNumber)], [["3", 3]])
})
