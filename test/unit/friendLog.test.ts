import { test } from "node:test"
import assert from "node:assert/strict"
import { peopleLabel } from "@/features/activity/labels"
import {
	pruneOlder,
	pruneReceived,
	repeatedPush,
	requestStep,
	withFriendChange,
} from "@/features/activity/requestStep"
import { placeIn } from "@/features/activity/store"
import type { PeopleEvent, PeopleKind, PeopleReason } from "@/features/activity/events"
import { toUserId } from "@/api/ids"

const event = (kind: PeopleKind, field?: PeopleReason): PeopleEvent => ({
	userId: 1,
	at: 0,
	kind,
	otherId: toUserId(2),
	...(field ? { field } : {}),
})

test("a request is logged once, and corrected when the first look was wrong", () => {
	assert.equal(requestStep(undefined, "received"), "log")
	assert.equal(requestStep(undefined, "sent"), "log")
	assert.equal(requestStep("received", "received"), "skip", "Roblox sending the event twice")
	assert.equal(requestStep("sent", "received"), "correct", "the list lagged the event")
})

test("ended requests say who ended them when that is known", () => {
	assert.equal(peopleLabel(event("requestDeclined", "you"), true), "You declined")
	assert.equal(peopleLabel(event("requestDeclined", "them"), true), "Your request ended")
	assert.equal(peopleLabel(event("requestDeclined", "canceled"), true), "You canceled")
	assert.equal(peopleLabel(event("requestDeclined", "blockedYou"), true), "Blocked you")
	assert.equal(peopleLabel(event("requestDeclined", "blockedByYou"), true), "You blocked them")
	assert.equal(peopleLabel(event("requestDeclined", "ended"), true), "Their request ended")
	assert.equal(peopleLabel(event("requestDeclined"), true), "Request ended")
})

test("older guesses are not repeated as facts", () => {
	// "byYou" was guessed from the request's direction before, so it only says it ended.
	assert.equal(peopleLabel(event("requestDeclined", "byYou"), true), "Their request ended")
	assert.equal(peopleLabel(event("requestDeclined", "byThem"), true), "Your request ended")
})

test("accepting says which side accepted", () => {
	assert.equal(peopleLabel(event("friendAdded", "you"), true), "You accepted")
	assert.equal(peopleLabel(event("friendAdded", "them"), true), "Accepted your request")
	assert.equal(peopleLabel(event("friendAdded"), true), "Friend added")
})

test("unfriending only blames someone when it is known", () => {
	assert.equal(peopleLabel(event("friendRemoved", "you"), true), "You unfriended")
	assert.equal(peopleLabel(event("friendRemoved", "blockedYou"), true), "Blocked you")
	assert.equal(peopleLabel(event("friendRemoved"), true), "No longer friends")
	assert.equal(peopleLabel(event("friendRemoved"), false), "Friend removed")
})

test("follows read from whose log it is", () => {
	assert.equal(peopleLabel(event("followerAdded"), true), "Followed you")
	assert.equal(peopleLabel(event("followerAdded"), false), "Followed them")
	assert.equal(peopleLabel(event("followingRemoved"), true), "You unfollowed")
	assert.equal(peopleLabel(event("followingRemoved"), false), "They unfollowed")
})

test("a push each open tab passes on is taken once", () => {
	const seen = new Map<string, number>()

	assert.equal(repeatedPush(seen, "FriendshipDeclined:1:2", 0), false)
	assert.equal(repeatedPush(seen, "FriendshipDeclined:1:2", 500), true, "from a second tab")
	assert.equal(repeatedPush(seen, "FriendshipDeclined:1:3", 600), false, "about someone else")
	assert.equal(repeatedPush(seen, "FriendshipDeclined:1:2", 10e3), false, "a new one later")
})

test("requests handled while no event came are dropped once the whole list is read", () => {
	const pending = { 1: "received", 2: "received", 3: "sent" } as const

	assert.deepEqual(pruneReceived(pending, [2]), { 2: "received", 3: "sent" })
	assert.deepEqual(pruneReceived(pending, []), { 3: "sent" }, "sent ones aren't in that list")
})

test("a live friend change is made to the saved list, which never holds hidden friends", () => {
	assert.deepEqual(withFriendChange([1, 2, -1], 3, true), [1, 2, 3])
	assert.deepEqual(withFriendChange([1, 2], 2, false), [1])
	assert.deepEqual(withFriendChange([1, 2], 2, true), [1, 2])
})

test("old entries are pruned from maps the background keeps", () => {
	const times = new Map([
		[1, 0],
		[2, 50],
	])

	pruneOlder(times, 100, 60)
	assert.deepEqual([...times.keys()], [2])
})

test("imported presence goes where it fits and skips time already recorded", () => {
	const record = (from: number, to: number) => ({ userId: toUserId(1), type: 1, from, to })
	const sorted = [record(0, 10), record(20, 30), record(40, 50)]

	assert.deepEqual(placeIn(sorted, record(10, 20)), { overlaps: false, at: 1 })
	assert.deepEqual(placeIn(sorted, record(60, 70)), { overlaps: false, at: 3 })
	assert.deepEqual(placeIn(sorted, record(-10, -5)), { overlaps: false, at: 0 })
	assert.equal(placeIn(sorted, record(25, 35)).overlaps, true)
	assert.equal(placeIn(sorted, record(20, 30)).overlaps, true)
})
