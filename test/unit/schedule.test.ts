import { test } from "node:test"
import assert from "node:assert/strict"
import {
	checksPerTick,
	checkTimes,
	estimateLoad,
	everyText,
	factorFor,
	intervalsFor,
	lastAnswer,
	MAX_CHECKS_PER_TICK,
	mostOverdue,
	readOverrides,
	sharedInterval,
	TRACKED_INTERVALS,
	type WatchChecks,
} from "@/features/activity/schedule"
import { checkedLine, checkedText } from "@/features/activity/shared"

test("the track dialog says how often a check really runs", () => {
	assert.equal(everyText(TRACKED_INTERVALS.game), "every 5 minutes")
	assert.equal(everyText(TRACKED_INTERVALS.group * 4), "every 80 minutes")
	assert.equal(everyText(TRACKED_INTERVALS.game / 8), "every minute", "never faster than the tick")
	assert.equal(everyText(TRACKED_INTERVALS.groupGames), "every 2 hours")
	assert.equal(everyText(TRACKED_INTERVALS.groupGames * 4), "every 8 hours")
})

test("a failed check keeps its last answer and is told apart", () => {
	const times = checkTimes({ friends: 300, follows: 200 }, { friends: 100, follows: 200 })

	assert.deepEqual(times, { friends: 100, follows: 200, failedAt: 300 })
	assert.equal(lastAnswer(times), 200)
	assert.deepEqual(checkTimes({ friends: 100 }, { friends: 100 }), { friends: 100 })
	assert.equal(lastAnswer(checkTimes({ badges: 50 }, {})), null)
	assert.equal(lastAnswer({ presence: 400, friends: 100 }), 400)
})

test("checked text never calls a failed try a check", () => {
	const now = Date.now()
	const minutesAgo = (count: number) => now - count * MINUTE

	assert.equal(checkedText(undefined), "Not checked yet")
	assert.equal(checkedText({ failedAt: now }), "Couldn't check yet. Roblox didn't answer")
	assert.equal(checkedText({ friends: minutesAgo(5) }), "Checked 5 minutes ago")
	assert.equal(
		checkedText({ friends: minutesAgo(5), failedAt: now }),
		"Checked 5 minutes ago, but the last try failed",
	)
	assert.equal(checkedLine([["followers", undefined]], now), "Couldn't check yet. Roblox didn't answer")
	assert.equal(checkedLine([["followers", minutesAgo(30)]]), "Followers checked 30 minutes ago")
	assert.equal(
		checkedLine([["followers", minutesAgo(30)]], now),
		"Followers checked 30 minutes ago, but the last try failed",
	)
})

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
	const overrides = readOverrides({ "user:1": "fastest", "user:2": "bogus", "game:3": "slow" }) ?? {}

	assert.deepEqual(overrides, { "user:1": "fastest", "game:3": "slow" })
	assert.equal(factorFor("user", 1, "normal", overrides), 1 / 8)
	assert.equal(factorFor("user", 2, "fast", overrides), 1 / 2)
	assert.equal(factorFor("game", 3, "fast", overrides), 2)
	assert.equal(readOverrides([1]), null)
	assert.equal(readOverrides("fast"), null)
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
		userFactors: Array<number>(40).fill(1 / 8),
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
		gameFactors: Array<number>(10).fill(1),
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
