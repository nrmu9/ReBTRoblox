import { test } from "node:test"
import assert from "node:assert/strict"
import { mergeLocal, mergeNotes, readLocalData } from "@/features/activity/localData"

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
		"4": { text: "  only in file  ", at: 5 },
		"5": { text: "no time" },
		"6": { text: " ", at: 40 },
		"0": { text: "zero", at: 1 },
		abc: { text: "x", at: 1 },
		"7": null,
	})

	assert.equal(changed, 3)
	assert.deepEqual(book, {
		"1": { text: "newer here", at: 20 },
		"2": { text: "newer in file", at: 20 },
		"3": { text: "same", at: 1 },
		"4": { text: "only in file", at: 5 },
		"5": { text: "no time", at: 0 },
	})
	assert.deepEqual(mergeNotes({}, [1, 2]), { book: {}, changed: 0 })
})

test("restored local data joins lists and keeps choices from the backup", () => {
	assert.deepEqual(mergeLocal("dislikedPlaces", ["1", "2"], ["2", "3", 4]), ["1", "2", "3"])
	assert.deepEqual(mergeLocal("hiddenNames", { a: ["A"] }, { a: ["old"], b: ["B"] }), {
		a: ["A"],
		b: ["B"],
	})
	assert.deepEqual(mergeLocal("svSettings", { tabwidth: 2 }, { tabwidth: 4 }), { tabwidth: 4 })
})

test("a backup's local part keeps only known keys", () => {
	assert.equal(readLocalData(null), null)
	assert.deepEqual(readLocalData({ localStorage: { svSettings: { a: 1 }, other: 1 } }), {
		profileNotes: {},
		localStorage: { svSettings: { a: 1 } },
	})
})
