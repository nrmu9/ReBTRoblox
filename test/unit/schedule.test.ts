import { test } from "node:test"
import assert from "node:assert/strict"
import {
	checksPerTick,
	estimateLoad,
	factorFor,
	intervalsFor,
	MAX_CHECKS_PER_TICK,
	mostOverdue,
	parseOverrides,
	sharedInterval,
	type WatchChecks,
} from "@/features/activity/schedule"

const MINUTE = 60e3
const HOUR = 60 * MINUTE
const normal = () => 1

test("someone playing is checked for badges most often, and offline least", () => {
	assert.equal(intervalsFor(2).badges, 5 * MINUTE)
	assert.equal(intervalsFor(1).badges, 15 * MINUTE)
	assert.equal(intervalsFor(0).badges, 30 * MINUTE)
	assert.equal(intervalsFor(null).badges, 30 * MINUTE)
})

test("being online makes every check but the profile sooner", () => {
	const offline = intervalsFor(0)
	const online = intervalsFor(1)

	for (const kind of ["friends", "badges", "favorites", "follows"] as const) {
		assert.ok(online[kind] < offline[kind], kind)
	}

	assert.equal(online.profile, offline.profile)
})

test("a speed scales every interval", () => {
	assert.equal(intervalsFor(0, 1 / 4).friends, intervalsFor(0).friends / 4)
	assert.equal(intervalsFor(2, 2).badges, intervalsFor(2).badges * 2)
})

test("checks never run are the most overdue", () => {
	const now = 100 * HOUR
	const due: WatchChecks = {
		1: { friends: now, profile: now, badges: now, favorites: now, follows: now },
	}

	const picked = mostOverdue([1, 2], due, () => 0, normal, now, 3)

	assert.equal(picked.length, 3)
	assert.ok(picked.every(({ userId }) => userId === 2))
})

test("nothing runs before its interval is up", () => {
	const now = 100 * HOUR
	const due: WatchChecks = {
		1: { friends: now - 29 * MINUTE, profile: now, badges: now, favorites: now, follows: now },
	}

	assert.deepEqual(
		mostOverdue([1], due, () => 0, normal, now, 3),
		[],
	)
	assert.deepEqual(
		mostOverdue([1], due, () => 1, normal, now, 3),
		[{ userId: 1, kind: "friends" }],
	)
	assert.deepEqual(
		mostOverdue(
			[1],
			due,
			() => 0,
			() => 1 / 2,
			now,
			3,
		),
		[{ userId: 1, kind: "friends" }],
	)
})

test("the furthest behind goes first, by how many intervals it missed", () => {
	const now = 100 * HOUR
	const all = { friends: now, profile: now, badges: now, favorites: now, follows: now }
	const due: WatchChecks = {
		// Badges two intervals late while playing, against friends 1.5 late offline.
		1: { ...all, badges: now - 10 * MINUTE },
		2: { ...all, friends: now - 45 * MINUTE },
	}
	const presence = (userId: number) => (userId === 1 ? 2 : 0)

	assert.deepEqual(mostOverdue([1, 2], due, presence, normal, now, 1), [{ userId: 1, kind: "badges" }])
	assert.deepEqual(mostOverdue([1, 2], due, presence, normal, now, 5), [
		{ userId: 1, kind: "badges" },
		{ userId: 2, kind: "friends" },
	])
})

test("overrides keep only known speeds and win over the global one", () => {
	const overrides = parseOverrides('{"user:1":"fastest","user:2":"bogus","game:3":"slow"}')

	assert.deepEqual(overrides, { "user:1": "fastest", "game:3": "slow" })
	assert.equal(factorFor("user", 1, "normal", overrides), 1 / 8)
	assert.equal(factorFor("user", 2, "fast", overrides), 1 / 2)
	assert.equal(factorFor("game", 3, "fast", overrides), 2)
	assert.deepEqual(parseOverrides("[1]"), {})
	assert.deepEqual(parseOverrides("not json"), {})
})

test("shared checks follow the global speed within a minute and twice the base", () => {
	assert.equal(sharedInterval(2 * MINUTE, 1 / 8), MINUTE)
	assert.equal(sharedInterval(5 * MINUTE, 1 / 2), 2.5 * MINUTE)
	assert.equal(sharedInterval(5 * MINUTE, 4), 10 * MINUTE)
})

test("the load grows with people and speed and gets a level", () => {
	const none = estimateLoad({ userFactors: [], gameFactors: [], groupFactors: [], globalFactor: 1 })
	const few = estimateLoad({ userFactors: [1, 1, 1], gameFactors: [1], groupFactors: [1], globalFactor: 1 })
	const many = estimateLoad({
		userFactors: Array(40).fill(1 / 8),
		gameFactors: [],
		groupFactors: [],
		globalFactor: 1 / 8,
	})

	assert.equal(none.requestsPerMinute, 0)
	assert.equal(none.level, 0)
	assert.ok(few.requestsPerMinute > 0 && few.level === 0)
	assert.equal(many.level, 3)
	assert.ok(many.behind)
})

test("games due together share one batch", () => {
	const one = estimateLoad({ userFactors: [], gameFactors: [1], groupFactors: [], globalFactor: 1 })
	const ten = estimateLoad({
		userFactors: [],
		gameFactors: Array(10).fill(1),
		groupFactors: [],
		globalFactor: 1,
	})

	assert.equal(one.requestsPerMinute, ten.requestsPerMinute)
})

test("a tick runs enough checks to keep up, within limits", () => {
	assert.equal(checksPerTick(0.5), 3)
	assert.equal(checksPerTick(8), 10)
	assert.equal(checksPerTick(100), MAX_CHECKS_PER_TICK)
})
