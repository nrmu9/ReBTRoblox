import { test } from "node:test"
import assert from "node:assert/strict"
import { ownAccounts, unwatchedSnapshot } from "@/features/activity/diff"
import { readEvent, type ActivityEvent } from "@/features/activity/events"
import { placeOnSteps } from "@/features/activity/matching"
import { eventKey } from "@/features/activity/store"
import { sinceLook } from "@/features/activity/write"

const HOUR = 3600e3

const event = (values: Record<string, unknown>): ActivityEvent => {
	const read = readEvent({ userId: 1, at: 0, kind: "profileChanged", ...values })

	if (!read) {
		throw new Error("not an event")
	}

	return read
}

const followers = (at: number, before: number, after: number, more = {}) =>
	event({ at, field: "followers", before, after, ...more })

test("changes of a kind found in one check are told apart in a backup", () => {
	const joined = [1, 2].map((id) => event({ field: "groupJoined", after: { id, name: "Group" } }))
	const lost = [1, 2].map((id) =>
		event({ field: "favoriteRemoved", before: { kind: "game", id, name: "A" } }),
	)
	const item = event({ field: "favoriteRemoved", before: { kind: "item", id: 1, name: "A" } })

	assert.equal(new Set([...joined, ...lost, item].map(eventKey)).size, 5)
	assert.equal(eventKey(followers(5, 1, 2)), eventKey(followers(5, 1, 2)))
})

test("a change says how early it could have been only after a long gap", () => {
	assert.deepEqual(sinceLook(0, 2 * HOUR), {})
	assert.deepEqual(sinceLook(0, 60 * HOUR), { from: 0 })
	assert.deepEqual(sinceLook(undefined, 60 * HOUR), {})
	assert.deepEqual(sinceLook(0, 5 * HOUR, 4 * HOUR), {}, "checks slowed down to every four hours")
	assert.deepEqual(sinceLook(0, 9 * HOUR, 4 * HOUR), { from: 0 })
	assert.equal(followers(5, 1, 2, { from: 3 }).from, 3, "kept when stored")

	const step = { id: 1, at: 60 * HOUR, before: 2, after: 1, from: 5 }
	assert.deepEqual(placeOnSteps([step], 0, 1)?.left, { at: 60 * HOUR, from: 5, workedOut: true })
})

test("unwatching forgets that person, but none of the user's own accounts", () => {
	const keys = ["requests:10", "friends:10", "follows:10", "friends:11", "friendsCount:11", "game:11"]
	const keep = new Set([12, ...ownAccounts(keys)])

	assert.deepEqual(
		keys.filter((key) => unwatchedSnapshot(key, keep)),
		["friends:11", "friendsCount:11"],
	)
})
