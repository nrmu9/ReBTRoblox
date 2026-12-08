import { test } from "node:test"
import assert from "node:assert/strict"
import { addChange, changeFor, changeOf, type UserChange } from "@/features/activity/changes"

test("changes waiting to be announced merge, the bigger one winning", () => {
	const pending = new Map<number, UserChange>()

	addChange(pending, [1, 2], "extend")
	addChange(pending, [2], "presence")
	addChange(pending, [2], "extend")
	addChange(pending, [3], "events")
	addChange(pending, [1], "events")

	const change = changeOf(pending, 5)

	assert.deepEqual(changeFor(change, 1), { presence: "extend", events: true })
	assert.deepEqual(changeFor(change, 2), { presence: "full", events: false })
	assert.deepEqual(changeFor(change, 3), { presence: "none", events: true })
	assert.equal(changeFor(change, 4), null)
})

test("everyone, or a change from an older version, counts as everything changed", () => {
	assert.deepEqual(changeFor(changeOf(null, 1), 7), { presence: "full", events: true })
	assert.deepEqual(changeFor({ users: [7], at: 1 }, 7), { presence: "full", events: true })
	assert.equal(changeFor({ users: [7], at: 1 }, 8), null)
})
