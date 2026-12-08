import { test } from "node:test"
import assert from "node:assert/strict"
import { seenNote, seenSince } from "@/features/activity/shared"

const H = 60 * 60e3
const M = 60e3

test("watched time counts offline stretches too, bridges the time between checks, and skips long gaps", () => {
	const segments = [
		{ type: 0, from: 0, to: 1 * H },
		{ type: 1, from: 1 * H + 5 * M, to: 2 * H },
		// The browser was closed for six hours.
		{ type: 0, from: 8 * H, to: 9 * H },
	]

	assert.equal(seenSince(segments, 0, 10 * H), 3 * H)
	assert.equal(seenSince(segments, 1.5 * H, 10 * H), 1.5 * H, "only from the start of the period")
	assert.equal(seenSince(segments, 0, 8.5 * H), 2.5 * H, "only up to now")
})

test("the note only shows when much of the period wasn't watched", () => {
	const all = [{ type: 0, from: 0, to: 10 * H }]
	assert.equal(seenNote([["today", 0]], all, 10 * H), null)
	assert.equal(seenNote([["today", 0]], [], 10 * H), null, "nothing watched is said elsewhere")

	const part = [{ type: 0, from: 0, to: 2 * H }]
	assert.equal(
		seenNote([["today", 0]], part, 10 * H),
		"Seen for 2h 0m of today. Activity is only seen while a browser with ReBTRoblox is open.",
	)
})
