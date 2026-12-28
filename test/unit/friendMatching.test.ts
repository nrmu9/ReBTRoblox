import { test } from "node:test"
import assert from "node:assert/strict"
import {
	friendsFromOthers,
	pastMatches,
	placeOnSteps,
	sortFriends,
	stepsAfter,
	type CountStep,
	type FriendLists,
} from "@/features/activity/matching"
import { isNamedCount, readEvent, type ActivityEvent } from "@/features/activity/events"
import { peopleLabel } from "@/features/activity/labels"
import { readState } from "@/features/activity/state"
import { toUserId } from "@/api/ids"

const lists = (over: Partial<FriendLists<number>>): FriendLists<number> => ({
	was: [],
	now: [],
	blanksWas: 0,
	blanksNow: 0,
	hidden: [],
	isGone: () => false,
	likelyHidden: () => {
		throw new Error("the numbers already say who")
	},
	...over,
})

const step = (at: number, before: number, after: number, id: number | undefined = at): CountStep => ({
	id,
	at,
	before,
	after,
})

const count = (id: number, at: number, before: number, after: number, more = {}) =>
	readEvent({ id, userId: 1, at, kind: "profileChanged", field: "friends", before, after, ...more })!

const hid = (at: number, after: boolean) =>
	readEvent({
		id: at,
		userId: 1,
		at,
		kind: "profileChanged",
		field: "friendsHidden",
		before: !after,
		after,
	})!

const person = (id: number, at: number, kind: string, otherId: number, more = {}): ActivityEvent =>
	readEvent({ id, userId: 1, at, kind, otherId, ...more })!

test("a friend who turns into a -1 is unavailable, not removed", async () => {
	const changes = await sortFriends(lists({ was: [1, 2, 3], now: [1, 2], blanksNow: 1 }))

	assert.deepEqual(changes.hid, [3])
	assert.deepEqual(changes.left, [])
	assert.deepEqual(changes.hidden, [3])
})

test("a friend who drops out with no new -1 has left", async () => {
	const changes = await sortFriends(
		lists({ was: [1, 2, 3], now: [1, 2], blanksWas: 4, blanksNow: 4, hidden: [9] }),
	)

	assert.deepEqual(changes.left, [3])
	assert.deepEqual(changes.hidden, [9])
	assert.equal(changes.settled, true)
})

test("a friend back from a -1 is not a new one, known or not", async () => {
	const known = await sortFriends(lists({ was: [1], now: [1, 2], blanksWas: 1, hidden: [2] }))
	const unknown = await sortFriends(lists({ was: [1], now: [1, 2], blanksWas: 1 }))

	for (const changes of [known, unknown]) {
		assert.deepEqual(changes.shown, [2])
		assert.deepEqual(changes.joined, [])
		assert.deepEqual(changes.hidden, [])
	}

	const swapped = await sortFriends(
		lists({ was: [1, 3], now: [1, 2], blanksWas: 1, blanksNow: 1, hidden: [2] }),
	)
	assert.deepEqual([swapped.shown, swapped.hid, swapped.left], [[2], [3], []])
})

test("one left and one unavailable asks which, and doesn't guess", async () => {
	const input = { was: [1, 2, 3], now: [1], blanksNow: 1 }
	const told = await sortFriends(lists({ ...input, likelyHidden: async () => [3] }))
	const untold = await sortFriends(lists({ ...input, likelyHidden: async () => [2, 3] }))
	const gone = await sortFriends(lists({ ...input, isGone: (id) => id === 2 }))

	assert.deepEqual([told.left, told.hid], [[2], [3]])
	assert.deepEqual([untold.left, untold.hid, untold.unsureLeft], [[], [], [2, 3]])
	assert.equal(untold.settled, false)
	assert.deepEqual([gone.left, gone.hid], [[3], [2]], "a deleted account stays as a -1")
})

test("a -1 that goes away names someone only when everyone behind one is known", async () => {
	const known = await sortFriends(lists({ was: [1], now: [1], blanksWas: 1, hidden: [2] }))
	const unknown = await sortFriends(lists({ was: [1], now: [1], blanksWas: 2, blanksNow: 1, hidden: [2] }))

	assert.deepEqual(known.left, [2])
	assert.deepEqual(unknown.left, [])
	assert.equal(unknown.settled, false)
	assert.deepEqual(unknown.hidden, [], "2 could be the one who left")
})

test("count changes are matched only when they add up", () => {
	assert.deepEqual(placeOnSteps([step(5, 100, 99)], 0, 1)?.left, { at: 5, workedOut: true })
	assert.deepEqual(placeOnSteps([step(5, 100, 98)], 0, 2)?.left, { at: 5, workedOut: true })
	assert.deepEqual(
		placeOnSteps([step(5, 100, 99), step(8, 99, 98)], 0, 2)?.left,
		{ at: 8, from: 5, workedOut: true },
		"who left first isn't known",
	)

	const mixed = placeOnSteps([step(5, 99, 100), step(8, 100, 99)], 1, 1)
	assert.deepEqual([mixed?.joined.at, mixed?.left.at], [5, 8])

	assert.equal(placeOnSteps([step(5, 100, 98)], 0, 1), null, "one of the two isn't known")
	assert.equal(placeOnSteps([step(5, 100, 99), step(8, 99, 100)], 0, 0), null)
	assert.equal(placeOnSteps([step(5, 100, 99), step(8, 98, 97)], 0, 2), null, "a change went unseen")
	assert.equal(placeOnSteps([], 0, 0), null)
})

test("a change seen in the same check as the list isn't worked out later", () => {
	const now: CountStep = { at: 9, before: 99, after: 100 }
	const placed = placeOnSteps([step(5, 100, 99), now], 1, 1)

	assert.deepEqual(placed, { joined: { at: 9 }, left: { at: 5, workedOut: true } })
})

test("only count changes since the list was read are used", () => {
	const events = [
		count(1, 10, 50, 100),
		count(2, 11, 90, 100),
		count(3, 20, 100, 99),
		count(4, 30, 99, 98),
		count(5, 5, 100, 97),
	]

	assert.deepEqual(
		stepsAfter(events, "friends", { at: 10, count: 100 }).map((found) => found.id),
		[3, 4],
		"the check that read the list logged how it got to 100",
	)
	assert.deepEqual(
		stepsAfter([count(1, 20, 100, 99, { named: true })], "friends", { at: 10, count: 100 }),
		[],
	)
})

test("someone else's log names who left while the list is hidden", () => {
	const theirs = (userId: number, at: number, kind: string, more = {}) =>
		readEvent({ id: at, userId, at, kind, otherId: 1, ...more })!
	const events = [
		theirs(2, 20, "friendRemoved"),
		theirs(3, 20, "friendRemoved", { field: "unsure" }),
		theirs(4, 20, "friendHidden"),
		theirs(5, 5, "friendRemoved"),
		theirs(6, 20, "friendRemoved"),
		theirs(7, 20, "friendRemoved"),
		theirs(7, 25, "friendAdded"),
		theirs(8, 20, "friendAdded"),
	]

	assert.deepEqual(friendsFromOthers(events, [2, 3, 4, 5, 7], 10), { joined: [8], left: [2] })
})

test("past changes are matched when a hidden list came back", () => {
	const removed = person(4, 100, "friendRemoved", 7)
	const events = [hid(10, true), count(3, 50, 100, 99), removed, hid(101, false)]

	assert.deepEqual(pastMatches(events), [{ steps: [3], people: [{ id: 4, at: 50, workedOut: true }] }])
	assert.deepEqual(pastMatches([...events, person(5, 100, "friendRemoved", 8)]), [], "one too many")
	assert.deepEqual(pastMatches(events.slice(1)), [], "never seen hidden")
	assert.deepEqual(
		pastMatches([
			hid(10, true),
			count(3, 50, 100, 99),
			person(4, 100, "friendRemoved", 7, { field: "deleted" }),
			hid(101, false),
		]),
		[],
		"a deleted friend still counts",
	)
})

test("what was worked out is stored and worded", () => {
	const left = person(1, 50, "friendRemoved", 7, { workedOut: true, from: 20 })
	assert.equal(left.kind === "friendRemoved" && left.workedOut && left.from, 20)
	assert.equal(isNamedCount(count(1, 1, 2, 1, { named: true })), true)
	assert.equal(isNamedCount(count(1, 1, 2, 1)), false)

	const label = (kind: string, more = {}) => {
		const event = person(1, 1, kind, 7, more)
		return "otherId" in event ? peopleLabel(event, false) : null
	}

	assert.equal(label("friendHidden"), "Unavailable in friend list")
	assert.equal(label("friendHidden", { field: "banned" }), "Account banned")
	assert.equal(label("friendRemoved", { field: "unsure" }), "Removed or unavailable")
	assert.equal(label("friendShown"), "Back in friend list")

	const read = { at: 5, count: 3, blanks: 1, hidden: [toUserId(2)] }
	assert.deepEqual(readState("friendsRead:1", read), read)
	assert.equal(readState("friendsRead:1", { at: 5 }), undefined)
})
