import { test } from "node:test"
import assert from "node:assert/strict"
import { backgroundScript } from "@/platform/messaging"
import { arrayOf, field, num } from "@/api/check"
import { bannedAmong, nameEvents, removedBecause } from "@/features/activity/users"
import { peopleLabel } from "@/features/activity/labels"
import type { PeopleEvent, PeopleKind, PeopleReason } from "@/features/activity/events"
import {
	displayNameOf,
	isGone,
	profileLink,
	UNAVAILABLE,
	userNames,
	usernameOf,
} from "@/features/activity/users"
import { toUserId } from "@/api/ids"

// Names found are kept for a while, so each test asks about its own ids.

// The test setup's port never answers, and nothing is remembered unless a test says so.
backgroundScript.ask = (async () => null) as typeof backgroundScript.ask

const user = (id: number) => ({ id, name: `user${id}`, displayName: `Person ${id}` })

/** The user ids a users request asked for. */
const askedIds = (body: unknown): number[] => arrayOf(field(body, "userIds"), num) ?? []

const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), { status, headers })

/** Answers each request with the next of `replies`, then names every id asked. */
const fakeRoblox = (...replies: Array<(ids: number[]) => Response>) => {
	const asked: number[][] = []

	globalThis.fetch = (async (_url: string, init: RequestInit) => {
		const ids = askedIds(JSON.parse(String(init.body)))
		asked.push(ids)
		const reply = replies.shift()
		return reply ? reply(ids) : answer(200, { data: ids.map(user) })
	}) as unknown as typeof fetch

	return asked
}

const noWait = async () => {}

test("names are asked for a hundred at a time, banned users included", async () => {
	const bodies: unknown[] = []

	globalThis.fetch = (async (_url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body))
		bodies.push(body)
		return answer(200, { data: askedIds(body).map(user) })
	}) as unknown as typeof fetch

	const ids = Array.from({ length: 150 }, (_, i) => toUserId(i + 1))
	const names = await userNames(ids)

	assert.deepEqual(
		bodies.map((body) => askedIds(body).length),
		[100, 50],
	)
	assert.ok(bodies.every((body) => field(body, "excludeBannedUsers") === false))
	assert.deepEqual(names.get(toUserId(150)), { name: "user150", displayName: "Person 150" })
})

test("a batch turned away with a 429 is asked again after the wait Roblox gives", async () => {
	const waits: number[] = []
	const asked = fakeRoblox(() => answer(429, {}, { "retry-after": "3" }))

	const names = await userNames([toUserId(1001), toUserId(1002)], async (ms) => void waits.push(ms))

	assert.equal(asked.length, 2)
	assert.deepEqual(waits, [3000])
	assert.equal(displayNameOf(names, toUserId(1002)), "Person 1002")
	assert.equal(usernameOf(names, toUserId(1002)), "@user1002")
})

test("each batch is asked again on its own, so one 429 drops nobody", async () => {
	const ids = Array.from({ length: 250 }, (_, i) => toUserId(2001 + i))
	const asked = fakeRoblox(
		(batch) => answer(200, { data: batch.map(user) }),
		() => answer(429, {}, { "x-ratelimit-reset": "1" }),
	)

	const names = await userNames(ids, noWait)

	assert.deepEqual(
		asked.map((batch) => batch.length),
		[100, 100, 100, 50],
	)
	assert.ok(ids.every((id) => names.get(id)?.name === `user${id}`))
})

test("server errors and no connection are tried again too", async () => {
	const asked = fakeRoblox(
		() => answer(503),
		() => {
			throw new TypeError("offline")
		},
	)

	const names = await userNames([toUserId(3001)], noWait)

	assert.equal(asked.length, 3)
	assert.equal(displayNameOf(names, toUserId(3001)), "Person 3001")
})

test("a lookup that keeps failing leaves the ids out and isn't kept, so the next one asks again", async () => {
	let asked = fakeRoblox(...Array.from({ length: 4 }, () => () => answer(429, {}, { "retry-after": "1" })))
	const names = await userNames([toUserId(4001)], noWait)

	assert.equal(asked.length, 4)
	assert.equal(names.has(toUserId(4001)), false)
	assert.equal(displayNameOf(names, toUserId(4001)), "User 4001")

	asked = fakeRoblox()
	const later = await userNames([toUserId(4001)], noWait)

	assert.equal(asked.length, 1)
	assert.equal(displayNameOf(later, toUserId(4001)), "Person 4001")
})

test("a long hold gives up at once instead of stalling whoever asked", async () => {
	const asked = fakeRoblox(() => answer(429, {}, { "retry-after": "120" }))
	let waited = false
	const names = await userNames([toUserId(4501)], async () => void (waited = true))

	assert.equal(waited, false)
	assert.equal(asked.length, 1)
	assert.equal(names.size, 0)
})

test("a request Roblox refuses outright isn't asked again", async () => {
	const asked = fakeRoblox(() => answer(400))
	const names = await userNames([toUserId(5001)], noWait)

	assert.equal(asked.length, 1)
	assert.equal(names.size, 0)
})

test("an account Roblox leaves out is shown as Roblox shows it, without a profile link", async () => {
	fakeRoblox((ids) => answer(200, { data: ids.filter((id) => id !== 6002).map(user) }))
	const names = await userNames([toUserId(6001), toUserId(6002)], noWait)

	assert.equal(names.get(toUserId(6002)), null)
	assert.equal(displayNameOf(names, toUserId(6002)), UNAVAILABLE)
	assert.equal(usernameOf(names, toUserId(6002)), "")
	assert.equal(profileLink(names, toUserId(6002)), undefined)
	assert.equal(profileLink(names, toUserId(6001)), "/users/6001/profile")
})

test("names found and accounts gone are kept, and only real ids are asked about", async () => {
	fakeRoblox((ids) => answer(200, { data: ids.filter((id) => id !== 7002).map(user) }))
	await userNames([toUserId(7001), toUserId(7002)], noWait)

	const asked = fakeRoblox()
	const names = await userNames(
		[
			toUserId(7001),
			toUserId(7002),
			toUserId(7002),
			toUserId(7003),
			toUserId(0),
			toUserId(-5),
			toUserId(Number.NaN),
		],
		noWait,
	)

	assert.deepEqual(asked, [[7003]])
	assert.equal(displayNameOf(names, toUserId(7001)), "Person 7001")
	assert.equal(names.get(toUserId(7002)), null)
	assert.equal(names.has(toUserId(0)), false)
})

test("nothing is asked when there is nobody to name", async () => {
	const asked = fakeRoblox()
	const names = await userNames([], noWait)

	assert.equal(asked.length, 0)
	assert.equal(names.size, 0)
})

test("events logged without names get them, and the names are stored", async () => {
	const sent: Array<[string, unknown]> = []
	const ask = backgroundScript.ask
	backgroundScript.ask = (async (name: string, data: unknown) => {
		sent.push([name, data])
		return null
	}) as typeof ask

	fakeRoblox((ids) => answer(200, { data: ids.filter((id) => id !== 8003).map(user) }))

	const events: PeopleEvent[] = [
		{ id: 1, userId: 1, at: 1, kind: "followerAdded", otherId: toUserId(8001) },
		{
			id: 2,
			userId: 1,
			at: 2,
			kind: "friendAdded",
			otherId: toUserId(8002),
			name: "kept",
			displayName: "Kept",
		},
		{ id: 3, userId: 1, at: 3, kind: "friendRemoved", otherId: toUserId(8003) },
		{ id: 4, userId: 1, at: 4, kind: "requestReceived", otherId: toUserId(8001) },
	]

	const names = await nameEvents(events)
	backgroundScript.ask = ask

	assert.equal(events[0]?.displayName, "Person 8001")
	assert.equal(events[3]?.name, "user8001")
	assert.equal(events[1]?.name, "kept", "a name logged at the time stays")
	assert.equal(events[2]?.name, undefined)
	assert.equal(names.get(toUserId(8003)), null)
	assert.deepEqual(sent, [
		["activityKnownNames", [8003]],
		[
			"activityFillNames",
			[
				{ id: 1, name: "user8001", displayName: "Person 8001" },
				{ id: 3, gone: true },
				{ id: 4, name: "user8001", displayName: "Person 8001" },
			],
		],
	])
})

test("an account Roblox no longer has keeps the name this log last saw, and every event about it is marked gone", async () => {
	const sent: Array<[string, unknown]> = []
	const ask = backgroundScript.ask
	backgroundScript.ask = (async (name: string, ids: number[]) => {
		sent.push([name, ids])
		return name === "activityKnownNames"
			? ids.filter((id) => id === 8102).map((id) => ({ id, name: "oldname", displayName: "Old Name" }))
			: null
	}) as typeof ask

	fakeRoblox((ids) => answer(200, { data: ids.filter((id) => id < 8102).map(user) }))

	const events: PeopleEvent[] = [
		{ id: 1, userId: 1, at: 1, kind: "friendRemoved", otherId: toUserId(8102) },
		{ id: 2, userId: 1, at: 2, kind: "friendRemoved", otherId: toUserId(8103) },
		{
			id: 3,
			userId: 1,
			at: 0,
			kind: "friendAdded",
			otherId: toUserId(8102),
			name: "oldname",
			displayName: "Old Name",
		},
	]
	const names = await nameEvents(events)
	backgroundScript.ask = ask

	assert.deepEqual(events[0], {
		id: 1,
		userId: 1,
		at: 1,
		kind: "friendRemoved",
		otherId: 8102,
		name: "oldname",
		displayName: "Old Name",
		gone: true,
	})
	assert.equal(events[2]?.gone, true, "a row named at the time loses its link too")
	assert.deepEqual(sent.at(-1), [
		"activityFillNames",
		[
			{ id: 1, name: "oldname", displayName: "Old Name", gone: true },
			{ id: 2, gone: true },
			{ id: 3, gone: true },
		],
	])
	assert.equal(displayNameOf(names, toUserId(8102)), "Old Name")
	assert.equal(usernameOf(names, toUserId(8102)), "@oldname")
	assert.equal(profileLink(names, toUserId(8102)), undefined)
	assert.equal(isGone(names, toUserId(8102)), true)
	assert.equal(displayNameOf(names, toUserId(8103)), UNAVAILABLE)
	assert.equal(isGone(names, toUserId(8103)), true)
})

test("events that all have names ask for nothing", async () => {
	const asked = fakeRoblox()
	const names = await nameEvents([
		{
			id: 1,
			userId: 1,
			at: 1,
			kind: "friendAdded",
			otherId: toUserId(9001),
			name: "a",
			displayName: "A",
		},
		{ id: 2, userId: 1, at: 2, kind: "profileChanged", field: "description", before: "", after: "Hi" },
	])

	assert.equal(asked.length, 0)
	assert.equal(names.size, 0)
})

test("banned people are the ones Roblox leaves out when banned users aren't asked for", async () => {
	const bodies: unknown[] = []

	globalThis.fetch = (async (_url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body))
		bodies.push(body)
		const ids = field(body, "excludeBannedUsers")
			? askedIds(body).filter((id) => id !== 8202)
			: askedIds(body)
		return answer(200, { data: ids.filter((id) => id !== 8203).map(user) })
	}) as unknown as typeof fetch

	const names = await userNames([toUserId(8201), toUserId(8202), toUserId(8203)], noWait)
	const banned = await bannedAmong(names, [toUserId(8201), toUserId(8202), toUserId(8203)], noWait)

	assert.deepEqual([...banned], [8202])
	assert.deepEqual(
		bodies.at(-1),
		{ userIds: [8201, 8202], excludeBannedUsers: true },
		"only accounts Roblox still has",
	)
	assert.equal(removedBecause(names, banned, toUserId(8201)), undefined)
	assert.equal(removedBecause(names, banned, toUserId(8202)), "banned")
	assert.equal(removedBecause(names, banned, toUserId(8203)), "deleted")
})

test("a removal caused by a ban or a deletion says so", () => {
	const removed = (kind: PeopleKind, field?: PeopleReason): PeopleEvent => ({
		userId: 1,
		at: 1,
		kind,
		otherId: toUserId(2),
		...(field ? { field } : {}),
	})

	assert.equal(peopleLabel(removed("friendRemoved", "banned"), true), "Account banned")
	assert.equal(peopleLabel(removed("followerRemoved", "deleted"), false), "Account deleted")
	assert.equal(peopleLabel(removed("friendRemoved"), true), "No longer friends")
	assert.equal(peopleLabel(removed("friendRemoved", "you"), true), "You unfriended")
})
