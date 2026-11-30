import { test } from "node:test"
import assert from "node:assert/strict"
import { heldAt, SAMPLE_HOLD, sampleDue } from "@/features/activity/samples"

test("a count is saved when it changes, or once it has gone unsaved for a while", () => {
	assert.equal(sampleDue(undefined, 5, 0), true, "the first look")
	assert.equal(sampleDue({ at: 0, value: 5 }, 5, 15 * 60e3), false)
	assert.equal(sampleDue({ at: 0, value: 5 }, 6, 15 * 60e3), true)
	assert.equal(sampleDue({ at: 0, value: 5 }, 5, SAMPLE_HOLD), true)
})

test("a count is put back at each check, held from the last one saved", () => {
	const saved = [
		{ at: 10, value: 1 },
		{ at: 40, value: 2 },
	]

	assert.deepEqual(heldAt(saved, [0, 10, 20, 30, 40, 50]), [
		{ at: 10, value: 1 },
		{ at: 20, value: 1 },
		{ at: 30, value: 1 },
		{ at: 40, value: 2 },
		{ at: 50, value: 2 },
	])
	assert.deepEqual(heldAt(saved, []), [])
	assert.deepEqual(heldAt([], [10, 20]), [])
})

test("samples saved on every check, as before, draw the same", () => {
	const saved = [
		{ at: 10, value: 3 },
		{ at: 20, value: 4 },
	]

	assert.deepEqual(heldAt(saved, [10, 20]), saved)
})
