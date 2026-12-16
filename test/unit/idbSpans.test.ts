import { test } from "node:test"
import assert from "node:assert/strict"
import { keySpans } from "@/platform/idb"

test("Ids in a row become one range whatever order they come in", () => {
	assert.deepEqual(keySpans([5, 3, 4, 1]), [
		[1, 1],
		[3, 5],
	])
	assert.deepEqual(keySpans([1, 2, 3]), [[1, 3]])
	assert.deepEqual(keySpans([]), [])
})

test("A range never covers a key that wasn't given", () => {
	const keys = [1, 2, 4, 7, 8, 9, 12]
	const covered = keySpans(keys).flatMap(([from, to]) =>
		Array.from({ length: Number(to) - Number(from) + 1 }, (_, i) => Number(from) + i),
	)

	assert.deepEqual(covered, keys)
})

test("Keys that aren't whole numbers stay on their own", () => {
	assert.deepEqual(keySpans(["b", 1.5, 2.5, "a"]), [
		[1.5, 1.5],
		[2.5, 2.5],
		["b", "b"],
		["a", "a"],
	])
})
