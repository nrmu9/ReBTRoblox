import { test } from "node:test"
import assert from "node:assert/strict"
import { bioVersions, hasOtherBio } from "@/features/activity/bioVersions"

const DAY = 86_400_000

test("logged changes give each bio once, newest first, with the one before the first change", () => {
	const versions = bioVersions(
		[
			{ before: "second", after: "", at: 3 * DAY },
			{ before: "first", after: "second", at: 1 * DAY },
		],
		{ text: "second", at: 2 * DAY },
	)

	assert.deepEqual(versions, [
		{ text: "", at: 3 * DAY, label: "Cleared" },
		{ text: "second", at: 1 * DAY, label: "Changed" },
		{ text: "first", at: 1 * DAY, label: "Until" },
	])
})

test("a saved bio the log doesn't have is added by the date it was seen", () => {
	const versions = bioVersions([{ before: "old", after: "new", at: 1 * DAY }], {
		text: "newer",
		at: 5 * DAY,
	})

	assert.deepEqual(
		versions.map(({ text, label }) => `${label} ${text}`),
		["Seen newer", "Changed new", "Until old"],
	)
})

test("only a saved copy is enough", () => {
	assert.deepEqual(bioVersions([], { text: "kept", at: DAY }), [{ text: "kept", at: DAY, label: "Seen" }])
	assert.deepEqual(bioVersions([], undefined), [])
})

test("history shows only when some stored bio differs from the one shown", () => {
	const saved = bioVersions([], { text: "hello", at: DAY })

	assert.equal(hasOtherBio(saved, ""), true)
	assert.equal(hasOtherBio(saved, "hello"), false)
	assert.equal(hasOtherBio(saved, null), true)
	assert.equal(hasOtherBio(bioVersions([{ before: "", after: "", at: DAY }], undefined), null), false)
})
