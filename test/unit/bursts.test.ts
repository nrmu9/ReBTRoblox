import { test } from "node:test"
import assert from "node:assert/strict"
import { burstKey, groupBursts, itemEvents, openTail } from "@/features/activity/bursts"
import { burstLabel, namesLine } from "@/features/activity/labels"
import type { ActivityEvent, PeopleEvent, PeopleKind, ProfileChange } from "@/features/activity/events"
import { toUserId } from "@/api/ids"

const MINUTE = 60e3
const DAY = 24 * 60 * MINUTE

const event = (at: number, kind: PeopleKind = "followerAdded", userId = 1): PeopleEvent => ({
	userId,
	at,
	kind,
	otherId: toUserId(2),
})

const change = (at: number, change: ProfileChange): ActivityEvent => ({
	userId: 1,
	at,
	kind: "profileChanged",
	...change,
})

const BADGE = { id: 1, name: "Badge" }
const GROUP = { id: 1, name: "Builders" }
const FAVORITE = { kind: "item", id: 1, name: "Hat" } as const

// Newest first, the way the logs list them.
const run = (count: number, from: number, step: number, kind?: PeopleKind) =>
	Array.from({ length: count }, (_, i) => event(from - i * step, kind))

const options = { keyOf: burstKey, dayOf: (at: number) => Math.floor(at / DAY) }

const shape = (events: ActivityEvent[]) =>
	groupBursts(events, options).map((item) => (item.burst ? item.events.length : "single"))

test("four or more close events of one kind fold into one burst", () => {
	assert.deepEqual(shape(run(150, DAY / 2, 4e3)), [150])
	assert.deepEqual(shape(run(4, DAY / 2, MINUTE)), [4])
})

test("short runs stay single rows", () => {
	assert.deepEqual(shape(run(3, DAY / 2, MINUTE)), ["single", "single", "single"])
})

test("a gap over 15 minutes ends a run", () => {
	const events = [...run(5, DAY / 2, MINUTE), ...run(5, DAY / 2 - 40 * MINUTE, MINUTE)]
	assert.deepEqual(shape(events), [5, 5])
	assert.deepEqual(shape(run(5, DAY / 2, 15 * MINUTE)), [5], "exactly 15 minutes still joins")
	assert.deepEqual(shape(run(4, DAY / 2, 16 * MINUTE)), ["single", "single", "single", "single"])
})

test("a run never crosses midnight", () => {
	assert.deepEqual(shape(run(8, DAY + 3 * MINUTE, MINUTE)), [4, 4])
})

test("another kind or subject in between breaks a run", () => {
	const events = [
		...run(4, DAY / 2, MINUTE),
		event(DAY / 2 - 4 * MINUTE, "friendAdded"),
		...run(4, DAY / 2 - 5 * MINUTE, MINUTE),
	]
	assert.deepEqual(shape(events), [4, "single", 4])

	const mixed = Array.from({ length: 6 }, (_, i) =>
		event(DAY / 2 - i * MINUTE, "followerAdded", (i % 2) + 1),
	)
	assert.deepEqual(shape(mixed), Array(6).fill("single"))
})

test("only profile changes that come in numbers burst", () => {
	assert.equal(burstKey(change(0, { field: "badge", after: BADGE })), "1:badge")
	assert.equal(burstKey(change(0, { field: "description", before: "", after: "Hi" })), null)
	assert.equal(burstKey({ userId: 1, at: 0, kind: "gameUpdated", after: { name: "Game" } }), null)
	assert.equal(burstKey(event(0, "requestReceived")), "1:requestReceived")
})

test("every event is kept, in order", () => {
	const events = [...run(6, DAY / 2, MINUTE), event(DAY / 2 - 60 * MINUTE, "friendRemoved")]
	assert.deepEqual(groupBursts(events, options).flatMap(itemEvents), events)
})

test("the open tail is the run that later events could still join", () => {
	assert.equal(openTail(run(10, DAY / 2, MINUTE), options), 0)
	assert.equal(openTail([event(DAY / 2, "friendAdded"), ...run(3, DAY / 2 - MINUTE, MINUTE)], options), 1)
	assert.equal(
		openTail([...run(3, DAY / 2, MINUTE), event(DAY / 2 - 3 * MINUTE, "friendAdded")], options),
		3,
	)
	assert.equal(openTail([], options), 0)
})

test("burst labels read naturally for each kind", () => {
	assert.equal(burstLabel(event(0), 152, true), "152 new followers")
	assert.equal(burstLabel(event(0, "followerRemoved"), 5, true), "5 unfollowed you")
	assert.equal(burstLabel(event(0, "followerRemoved"), 5, false), "5 unfollowed them")
	assert.equal(burstLabel(event(0, "followingAdded"), 12, true), "You followed 12 people")
	assert.equal(burstLabel(event(0, "followingAdded"), 12, false), "They followed 12 people")
	assert.equal(burstLabel(event(0, "requestReceived"), 4, true), "4 friend requests received")
	assert.equal(burstLabel(event(0, "friendAdded"), 1200, true), "1,200 friends added")
	assert.equal(burstLabel(change(0, { field: "badge", after: BADGE }), 9, true), "9 badges earned")
	assert.equal(
		burstLabel(change(0, { field: "groupJoined", after: GROUP }), 4, true),
		"Joined 4 communities",
	)
	assert.equal(
		burstLabel(change(0, { field: "favoriteAdded", after: FAVORITE }), 1, true),
		"1 favorite added",
	)
})

test("names lines list a few, then count the rest", () => {
	assert.equal(namesLine(["Ann"]), "Ann")
	assert.equal(namesLine(["Ann", "Bo"]), "Ann and Bo")
	assert.equal(namesLine(["Ann", "Bo"], 152), "Ann, Bo and 150 others")
	assert.equal(namesLine(["Ann", "Bo"], 3), "Ann, Bo and 1 other")
})
