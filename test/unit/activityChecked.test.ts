import { test } from "node:test"
import assert from "node:assert/strict"
import { checkedOfflineByDay } from "@/features/activity/timeline"
import { quietStretches } from "@/features/activity/quiet"
import { startOfDay } from "@/features/activity/shared"

const H = 3600e3
const day = startOfDay(Date.UTC(2026, 11, 9, 12))

test("offline checks show on their day, and only the watcher's", () => {
	const segments = [
		{ type: 0, from: day + 2 * H, to: day + 4 * H, checks: 30 },
		{ type: 2, from: day + 5 * H, to: day + 6 * H },
		{ type: 0, from: day + 7 * H, to: day + 8 * H },
	]

	assert.deepEqual(
		[...checkedOfflineByDay(segments, [])],
		[[day, [{ index: 0, start: day + 2 * H, end: day + 4 * H }]]],
	)
})

test("a check spell over midnight splits, and one long enough for its own row is left out", () => {
	const night = { type: 0, from: day + 22 * H, to: day + 26 * H, checks: 20 }
	const days = checkedOfflineByDay([night], [])
	assert.equal(days.size, 2)

	const long = [{ type: 0, from: day, to: day + 30 * H, checks: 400 }]
	assert.equal(checkedOfflineByDay(long, quietStretches(long)).size, 0)
})
