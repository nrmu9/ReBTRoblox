import { test } from "node:test"
import assert from "node:assert/strict"
import { joinCounts } from "@/features/activity/countRows"
import { ownAccounts, unwatchedSnapshot } from "@/features/activity/diff"
import { isCountChange, readEvent, type ActivityEvent } from "@/features/activity/events"
import { placeOnSteps } from "@/features/activity/matching"
import { eventKey } from "@/features/activity/store"
import { sinceLook } from "@/features/activity/write"

const HOUR = 3600e3
const DAY = 24 * HOUR
const dayOf = (at: number) => Math.floor(at / DAY)

const event = (values: Record<string, unknown>): ActivityEvent => {
	const read = readEvent({ userId: 1, at: 0, kind: "profileChanged", ...values })

	if (!read) {
		throw new Error("not an event")
	}

	return read
}

const followers = (at: number, before: number, after: number, more = {}) =>
	event({ at, field: "followers", before, after, ...more })

const person = (at: number, kind: string, otherId: number, more = {}) => event({ at, kind, otherId, ...more })

const shape = (events: ActivityEvent[]) =>
	joinCounts(events, dayOf).map((row) => (isCountChange(row) ? `${row.before}>${row.after}` : row.kind))

test("changes of a kind found in one check are told apart in a backup", () => {
	const joined = [1, 2].map((id) => event({ field: "groupJoined", after: { id, name: "Group" } }))
	const lost = [1, 2].map((id) =>
		event({ field: "favoriteRemoved", before: { kind: "game", id, name: "A" } }),
	)
	const item = event({ field: "favoriteRemoved", before: { kind: "item", id: 1, name: "A" } })

	assert.equal(new Set([...joined, ...lost, item].map(eventKey)).size, 5)
	assert.equal(eventKey(followers(5, 1, 2)), eventKey(followers(5, 1, 2)))
})

test("a day's follower counts become one row, with older pages added later", () => {
	const newest = [followers(5 * HOUR, 12, 15), followers(3 * HOUR, 11, 12)]
	const older = [followers(2 * HOUR, 10, 11), followers(-HOUR, 5, 10)]
	const row = joinCounts(newest, dayOf)

	assert.deepEqual(shape(newest), ["11>15"])
	assert.equal(row[0]?.from, 3 * HOUR)
	assert.deepEqual(shape([...row, ...older]), ["10>15", "5>10"], "the day before stays apart")
})

test("other people's counts and friend counts are not joined", () => {
	const friends = (at: number, before: number, after: number) =>
		event({ at, field: "friends", before, after })

	assert.deepEqual(shape([followers(5, 2, 3, { userId: 2 }), followers(4, 1, 2)]), ["2>3", "1>2"])
	assert.deepEqual(shape([friends(5, 2, 3), friends(4, 1, 2)]), ["2>3", "1>2"])
})

test("a count its own people already explain is left out", () => {
	const added = person(1000, "followerAdded", 7)

	assert.deepEqual(shape([added, followers(1000, 1, 2)]), ["followerAdded"])
	assert.deepEqual(shape([added, followers(1000, 1, 4)]), ["followerAdded", "1>4"], "two aren't named")
	assert.deepEqual(shape([person(1000 + HOUR, "followerAdded", 7), followers(1000, 1, 2)]).length, 2)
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
