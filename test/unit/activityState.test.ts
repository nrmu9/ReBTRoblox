import { test } from "node:test"
import assert from "node:assert/strict"
import { readState } from "@/features/activity/state"
import { readEvent, readPresence } from "@/features/activity/store"

// Values as earlier versions saved them. Each must read back as it was.

test("snapshots read as they were saved", () => {
	const profile = {
		name: "builder",
		displayName: "Builder",
		description: "",
		isBanned: false,
		avatar: "https://tr.rbxcdn.com/30DAY-Avatar-0123456789ABCDEF0123456789ABCDEF-Png/150/150/Avatar/Png/noFilter",
		groups: { "7": "Old Group", "8": { name: "New Group", role: "Member", rank: 1 } },
		wearing: [1, 2, 3],
	}

	const { wearing: _wearing, ...unworn } = profile

	assert.deepEqual(
		readState("profile:1", profile),
		profile,
		"groups by name only, from before ranks were kept",
	)
	assert.deepEqual(
		readState("profile:1", { ...unworn, avatar: null }),
		{ ...unworn, avatar: null },
		"an avatar that never rendered, saved before what they wear was read",
	)
	assert.equal(readState("profile:1", { ...profile, name: 5 }), undefined)
	assert.equal(readState("profile:1", undefined), undefined, "never saved")

	const follows = {
		followersCount: 1500,
		followingsCount: 2,
		followers: null,
		recentFollowers: [4, 5],
		followings: [6, 7],
	}

	assert.deepEqual(readState("follows:1", follows), follows)
	assert.deepEqual(readState("badges:1", { ids: [9], checkedAt: 10 }), { ids: [9], checkedAt: 10 })
	assert.deepEqual(
		readState("favorites:1", {
			games: { "3": { name: "Game", placeId: 4 } },
			items: { "8": { "5": { name: "Hat" } } },
		}),
		{
			games: { "3": { name: "Game", placeId: 4 } },
			items: { "8": { "5": { name: "Hat" } } },
		},
	)
	assert.deepEqual(readState("friends:1", [2, 3]), [2, 3])
	assert.equal(readState("friendsCount:1", 12), 12)
})

test("tracked games and communities read with and without their later fields", () => {
	const game = { name: "Game", placeId: 2, updated: "2026-10-20T10:00:00Z" }

	assert.deepEqual(readState("game:1", game), game, "saved before counts were kept")
	assert.deepEqual(readState("game:1", { ...game, saved: { visits: { at: 1, value: 2 } } }), {
		...game,
		saved: { visits: { at: 1, value: 2 } },
	})

	const group = { name: "Group", description: "", shout: null, shoutAt: null }

	assert.deepEqual(readState("group:1", group), group, "saved before its games were")
	assert.deepEqual(readState("group:1", { ...group, games: [3] }), { ...group, games: [3] })
	assert.deepEqual(readState("trackChecks", { "game:1": 5, "group:2": 6, "groupGames:2": 7 }), {
		"game:1": 5,
		"group:2": 6,
		"groupGames:2": 7,
	})
})

test("check times and requests read as saved", () => {
	const checks = { "1": { friends: 10, profile: 11 }, "2": {} }

	assert.deepEqual(readState("watchChecks", checks), checks)
	assert.deepEqual(readState("watchChecksAnswered", checks), checks)
	assert.deepEqual(readState("watchTimes", { presence: 1, answered: 2 }), { presence: 1, answered: 2 })
	assert.deepEqual(readState("watchOwnUser", { id: 5, at: 6 }), { id: 5, at: 6 })
	assert.equal(readState("presenceMoved", true), true)

	const requests = { pending: { "3": "received", "4": "sent" } }

	assert.deepEqual(readState("requests", requests), requests, "the one every account shared")
	assert.deepEqual(readState("requests:1", requests), requests)
})

test("presence and events read as the database keeps them", () => {
	const presence = { id: 4, userId: 1, type: 2, from: 10, to: 20, placeId: 5, gameId: "abc", checks: 2 }
	const migrated = { userId: 1, type: 0, from: 10, to: 20 }

	assert.deepEqual(readPresence(presence), presence)
	assert.deepEqual(readPresence(migrated), migrated, "moved from extension storage, without an id")
	assert.equal(readPresence({ ...presence, from: "10" }), null)

	const sample = { id: 9, userId: -5, at: 30, kind: "sample", field: "players", after: 12 }
	const avatar = {
		id: 10,
		userId: 1,
		at: 40,
		kind: "profileChanged",
		field: "avatar",
		before: "a",
		after: "b",
		items: { added: [{ id: 1, name: "Hat" }], removed: [] },
	}

	assert.deepEqual(readEvent(sample), sample, "a tracked game's count, under its negative id")
	assert.deepEqual(readEvent(avatar), avatar)
	assert.deepEqual(readEvent({ userId: 1, at: 1, kind: "friendAdded", otherId: 2, gone: true }), {
		userId: 1,
		at: 1,
		kind: "friendAdded",
		otherId: 2,
		gone: true,
	})
	assert.equal(readEvent({ ...sample, kind: "unknown" }), null)
	assert.equal(readEvent({ ...sample, otherId: "2" }), null)
})

test("every kind of event reads back exactly as each version wrote it", () => {
	const base = { id: 1, userId: 1, at: 50 }
	const written = [
		{
			...base,
			kind: "friendRemoved",
			otherId: 2,
			exact: true,
			field: "blockedYou",
			name: "a",
			displayName: "A",
		},
		{ ...base, kind: "requestDeclined", otherId: 2, field: "byThem" },
		{ ...base, kind: "followerRemoved", otherId: 2, field: "deleted", gone: true },
		{ ...base, kind: "profileChanged", field: "name", before: "old", after: "new" },
		{ ...base, kind: "profileChanged", field: "description", before: "", after: "Hi" },
		{ ...base, kind: "profileChanged", field: "isBanned", before: false, after: true },
		{ ...base, kind: "profileChanged", field: "avatar", before: "a", after: "b" },
		{ ...base, kind: "profileChanged", field: "groupJoined", after: { id: 3, name: "Builders" } },
		{ ...base, kind: "profileChanged", field: "groupLeft", before: { id: 3, name: "Builders" } },
		{
			...base,
			kind: "profileChanged",
			field: "groupRole",
			before: { id: 3, name: "Builders", role: "Member", rank: 1 },
			after: { id: 3, name: "Builders", role: "Admin", rank: 200 },
		},
		{ ...base, exact: true, kind: "profileChanged", field: "badge", after: { id: 4, name: "Win" } },
		{
			...base,
			kind: "profileChanged",
			field: "badge",
			after: { id: 4, name: "Win", placeId: 5, gameName: undefined },
		},
		{
			...base,
			kind: "profileChanged",
			field: "favoriteAdded",
			after: { kind: "game", id: 6, name: "G", placeId: 7 },
		},
		{
			...base,
			kind: "profileChanged",
			field: "favoriteRemoved",
			before: { kind: "item", id: 8, name: "Hat" },
		},
		{ ...base, kind: "profileChanged", field: "followers", before: 10, after: 12 },
		{ ...base, kind: "profileChanged", field: "friends", before: 10, after: 9 },
		{ ...base, userId: -4, kind: "sample", field: "members", after: 0 },
		{ ...base, userId: -4, exact: true, kind: "gameUpdated", after: { name: "Game" } },
		{
			...base,
			userId: -3,
			exact: false,
			kind: "shoutChanged",
			after: { body: "Hello", posterId: undefined, posterName: undefined },
		},
		{ ...base, userId: -3, kind: "shoutChanged", after: { body: "Hello", posterId: 2, posterName: "A" } },
		{
			...base,
			userId: -3,
			kind: "groupGameAdded",
			after: { id: 9, name: "New", placeId: undefined },
		},
	]

	for (const event of written) {
		assert.deepEqual(readEvent(event), event, `${event.kind} ${"field" in event ? event.field : ""}`)
	}
})

test("an event that fits no kind is skipped", () => {
	const base = { userId: 1, at: 50 }

	assert.equal(readEvent({ ...base, kind: "friendAdded" }), null, "no one it is about")
	assert.equal(readEvent({ ...base, kind: "friendAdded", otherId: 2, field: "maybe" }), null)
	assert.equal(
		readEvent({ ...base, kind: "profileChanged", field: "pronouns", before: "a", after: "b" }),
		null,
	)
	assert.equal(readEvent({ ...base, kind: "profileChanged", field: "name", after: "b" }), null)
	assert.equal(readEvent({ ...base, kind: "profileChanged", field: "badge", after: { id: 4 } }), null)
	assert.equal(
		readEvent({ ...base, kind: "profileChanged", field: "avatar", before: "a", after: "b", items: [] }),
		null,
	)
	assert.equal(readEvent({ ...base, kind: "sample", field: "players", after: "12" }), null)
	assert.equal(readEvent({ ...base, kind: "sample", field: "rating", after: 1 }), null)
	assert.equal(readEvent({ ...base, kind: "shoutChanged", after: { posterId: 2 } }), null)
})
