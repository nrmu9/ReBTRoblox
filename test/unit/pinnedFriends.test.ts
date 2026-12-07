import { test } from "node:test"
import assert from "node:assert/strict"
import { pinFirst, readPinned } from "@/features/profile/pinOrder"
import { getSettingDef } from "@/features/settings"
import { decodeJson } from "@/platform/settings/json"
import { normalizeNote } from "@/features/profile/noteBook"

test("pinned friends come first, in the order they were pinned", () => {
	const list = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]

	assert.deepEqual(
		pinFirst(list, [4, 2]).map((item) => item.id),
		[4, 2, 1, 3, 5],
	)
	assert.deepEqual(
		pinFirst(list, [9]).map((item) => item.id),
		[1, 2, 3, 4, 5],
	)
	assert.deepEqual(pinFirst([null, { id: "3" }, { id: 1 }], [3]), [{ id: "3" }, null, { id: 1 }])
})

test("the pinned list reads back only real ids, once each", () => {
	const codec = getSettingDef("profile.pinnedFriendIds")?.json
	assert.ok(codec)
	assert.deepEqual(decodeJson(codec, '[4,2,4,-1,1.5,"7"]'), [4, 2])
	assert.deepEqual(decodeJson(codec, ""), [])
	assert.deepEqual(decodeJson(codec, "{"), [])
	assert.deepEqual(decodeJson(codec, '{"a":1}'), [])
	assert.equal(readPinned(undefined), null)
})

test("notes are trimmed, capped plain text", () => {
	assert.equal(normalizeNote("  met in Jailbreak\r\nnice  "), "met in Jailbreak\nnice")
	assert.equal(normalizeNote("x".repeat(600)).length, 500)
	assert.equal(normalizeNote(5), "")
	assert.equal(normalizeNote(undefined), "")
})
