import { test } from "node:test"
import assert from "node:assert/strict"
import { QUIET_MIN, quietStretches } from "@/features/activity/quiet"

const H = 3600e3

test("offline sightings in a row group into one spell, its checks added up", () => {
	const segments = [
		{ type: 0, from: 0, to: 10 * H, checks: 300 },
		{ type: 0, from: 20 * H, to: 40 * H, checks: 500 },
	]

	assert.deepEqual(quietStretches(segments), [{ from: 0, to: 40 * H, checks: 800 }])
})

test("being online ends a spell, and short ones are left to the day rows", () => {
	const segments = [
		{ type: 0, from: 0, to: 2 * H },
		{ type: 2, from: 3 * H, to: 4 * H },
		{ type: 0, from: 5 * H, to: 5 * H + QUIET_MIN, checks: 3 },
		{ type: 1, from: 30 * H, to: 31 * H },
	]

	assert.deepEqual(quietStretches(segments), [{ from: 5 * H, to: 5 * H + QUIET_MIN, checks: 3 }])
})

test("someone never seen online is one spell", () => {
	assert.deepEqual(quietStretches([{ type: 0, from: 0, to: 3 * 24 * H, checks: 2000 }]).length, 1)
	assert.deepEqual(quietStretches([]), [])
})
