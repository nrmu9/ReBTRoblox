import { test } from "node:test"
import assert from "node:assert/strict"
import { mergeNotes, notesIn } from "@/features/settingsPanel/backupNotes"

test("only readable notes for real user ids come out of a file", () => {
	assert.deepEqual(
		notesIn({
			"1": { text: "  hi  ", at: 5 },
			"0": { text: "zero", at: 1 },
			abc: { text: "x", at: 1 },
			"2": { text: "", at: 1 },
			"3": { text: "no time" },
			"4": null,
		}),
		{ "1": { text: "hi", at: 5 }, "3": { text: "no time", at: 0 } },
	)
	assert.deepEqual(notesIn([1, 2]), {})
})

test("restoring keeps whichever note was written last", () => {
	const current = {
		"1": { text: "newer here", at: 20 },
		"2": { text: "older here", at: 10 },
		"3": { text: "same", at: 1 },
	}
	const { book, changed } = mergeNotes(current, {
		"1": { text: "older in file", at: 10 },
		"2": { text: "newer in file", at: 20 },
		"3": { text: "same", at: 30 },
		"4": { text: "only in file", at: 5 },
	})

	assert.equal(changed, 2)
	assert.deepEqual(book, {
		"1": { text: "newer here", at: 20 },
		"2": { text: "newer in file", at: 20 },
		"3": { text: "same", at: 1 },
		"4": { text: "only in file", at: 5 },
	})
})
