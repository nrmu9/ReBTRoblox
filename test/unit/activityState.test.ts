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
