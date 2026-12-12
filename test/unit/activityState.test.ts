import { test } from "node:test"
import assert from "node:assert/strict"
import { readState } from "@/features/activity/state"
import { fieldOf } from "@/features/activity/events"
import { readEvent, readPresence } from "@/features/activity/store"
import { must } from "@/util"

/** JSON leaves out keys holding undefined. */
const definedOnly = (event: object): unknown => JSON.parse(JSON.stringify(event))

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
		// Keys left holding undefined read as missing.
		assert.deepEqual(
			readEvent(event),
			definedOnly(event),
			`${event.kind} ${"field" in event ? event.field : ""}`,
		)
	}
})

test("shapes from earlier versions read as the log showed them", () => {
	const base = { id: 1, userId: 1, at: 50 }

	// Before your own friends list left out hidden friends, on 2026-10-20.
	assert.deepEqual(readEvent({ ...base, kind: "friendRemoved", otherId: -1 }), {
		...base,
		kind: "friendRemoved",
		otherId: -1,
	})
	// Requests ended before 2026-10-22 guessed who ended them.
	assert.equal(
		fieldOf(must(readEvent({ ...base, kind: "requestDeclined", otherId: 2, field: "byYou" }))),
		"byYou",
	)
	assert.equal(
		fieldOf(must(readEvent({ ...base, kind: "requestDeclined", otherId: 2, field: "canceled" }))),
		"canceled",
	)
	assert.equal(
		fieldOf(must(readEvent({ ...base, kind: "followingRemoved", otherId: 2, field: "banned" }))),
		"banned",
	)
	// Names straight from the users API, before 2026-11-30, could lack a display name.
	assert.deepEqual(
		readEvent({ ...base, kind: "profileChanged", field: "displayName", before: undefined, after: "New" }),
		{ ...base, kind: "profileChanged", field: "displayName", before: "", after: "New" },
	)
	assert.deepEqual(
		readEvent({ ...base, kind: "friendAdded", otherId: 2, name: "a", displayName: undefined }),
		{ ...base, kind: "friendAdded", otherId: 2, name: "a" },
	)
	// A role Roblox left out was saved blank, at rank 0.
	assert.deepEqual(
		readEvent({
			...base,
			kind: "profileChanged",
			field: "groupRole",
			before: { id: 3, name: "B", role: "", rank: 0 },
			after: { id: 3, name: "B", role: "Admin", rank: 200 },
		}),
		{
			...base,
			kind: "profileChanged",
			field: "groupRole",
			before: { id: 3, name: "B", role: "", rank: 0 },
			after: { id: 3, name: "B", role: "Admin", rank: 200 },
		},
	)
	// A build from before 2026-10-21, run after a newer one, read the new group entries as names.
	assert.deepEqual(
		readEvent({
			...base,
			kind: "profileChanged",
			field: "groupLeft",
			before: { id: 3, name: { name: "B", role: "Member", rank: 1 } },
		}),
		{ ...base, kind: "profileChanged", field: "groupLeft", before: { id: 3, name: "B" } },
	)
	// Before 2026-11-30 a favorite game without a root place kept the key.
	assert.deepEqual(
		readEvent({
			...base,
			kind: "profileChanged",
			field: "favoriteAdded",
			after: { kind: "game", id: 6, name: "G", placeId: undefined },
		}),
		{
			...base,
			kind: "profileChanged",
			field: "favoriteAdded",
			after: { kind: "game", id: 6, name: "G" },
		},
	)
	assert.deepEqual(
		readEvent({
			...base,
			kind: "profileChanged",
			field: "avatar",
			before: "a",
			after: "b",
			items: { added: [{ id: 7, name: "Item 7" }], removed: [] },
		}),
		{
			...base,
			kind: "profileChanged",
			field: "avatar",
			before: "a",
			after: "b",
			items: { added: [{ id: 7, name: "Item 7" }], removed: [] },
		},
	)
})

test("imported values of another shape read as the log showed them", () => {
	const base = { userId: 1, at: 50 }

	// Imports before 2026-12-08 kept whatever the file held.
	assert.deepEqual(
		readEvent({ ...base, kind: "friendAdded", otherId: 2, name: null, exact: "yes", gone: false }),
		{ ...base, kind: "friendAdded", otherId: 2 },
		"a key holding the wrong type is left out, not the event",
	)
	assert.deepEqual(
		readEvent({ ...base, kind: "friendRemoved", otherId: 2, field: "maybe" }),
		{ ...base, kind: "friendRemoved", otherId: 2 },
		"a reason this version doesn't know reads as none, which the log labelled the same",
	)
	assert.deepEqual(
		readEvent({ ...base, kind: "profileChanged", field: "followers", before: "10", after: null }),
		{ ...base, kind: "profileChanged", field: "followers", before: 10, after: 0 },
		"counts as the log read them, with Number",
	)
	assert.deepEqual(readEvent({ ...base, kind: "sample", field: "players", after: "12" }), {
		...base,
		kind: "sample",
		field: "players",
		after: 12,
	})
	assert.deepEqual(
		readEvent({ ...base, kind: "profileChanged", field: "isBanned", before: 0, after: "yes" }),
		{ ...base, kind: "profileChanged", field: "isBanned", before: false, after: true },
	)
	assert.deepEqual(
		readEvent({
			...base,
			kind: "profileChanged",
			field: "favoriteRemoved",
			before: { kind: "bundle", id: 8, name: "Kit" },
		}),
		{
			...base,
			kind: "profileChanged",
			field: "favoriteRemoved",
			before: { kind: "item", id: 8, name: "Kit" },
		},
		"anything but a game linked to the catalog",
	)
	assert.deepEqual(readEvent({ ...base, kind: "profileChanged", field: "badge", after: { id: 4 } }), {
		...base,
		kind: "profileChanged",
		field: "badge",
		after: { id: 4, name: "" },
	})
	assert.deepEqual(readEvent({ ...base, userId: -3, kind: "shoutChanged", after: { posterId: 2 } }), {
		...base,
		userId: -3,
		kind: "shoutChanged",
		after: { body: "", posterId: 2 },
	})
	assert.deepEqual(readEvent({ ...base, userId: -3, kind: "groupGameAdded", after: null }), {
		...base,
		userId: -3,
		kind: "groupGameAdded",
		after: {},
	})
	assert.deepEqual(readEvent({ ...base, userId: -4, kind: "gameUpdated" }), {
		...base,
		userId: -4,
		kind: "gameUpdated",
		after: { name: "" },
	})
})

test("a change this version doesn't know is kept under its stored name", () => {
	const base = { userId: 1, at: 50 }
	const future = readEvent({ ...base, kind: "profileChanged", field: "pronouns", before: "a", after: "b" })

	assert.deepEqual(future, {
		...base,
		kind: "profileChanged",
		field: "other",
		storedField: "pronouns",
		before: "a",
		after: "b",
	})
	assert.equal(fieldOf(must(future)), "pronouns", "imports still match it to the stored one")
	assert.deepEqual(readEvent({ ...base, kind: "profileChanged", field: "groupJoined", after: "B" }), {
		...base,
		kind: "profileChanged",
		field: "other",
		storedField: "groupJoined",
		after: "B",
	})
	assert.deepEqual(readEvent({ ...base, kind: "profileChanged" }), {
		...base,
		kind: "profileChanged",
		field: "other",
		storedField: undefined,
	})
})

test("only events no version could show are skipped", () => {
	const base = { userId: 1, at: 50 }

	assert.equal(readEvent({ ...base, kind: "friendAdded" }), null, "every log linked to the other account")
	assert.equal(readEvent({ ...base, kind: "friendAdded", otherId: "2" }), null)
	assert.equal(readEvent({ ...base, kind: "sample", field: "rating", after: 1 }), null, "no chart drew it")
	assert.equal(readEvent({ ...base, kind: "pinned" }), null, "every page reads by kind")
	assert.equal(readEvent({ ...base, userId: "1", kind: "friendAdded", otherId: 2 }), null)
	assert.equal(readEvent({ ...base, at: Number.NaN, kind: "friendAdded", otherId: 2 }), null)
})

test("saved profile parts read on their own, so a damaged one leaves the rest", () => {
	const kept = {
		bio: { text: "hello", at: 1 },
		names: { list: ["a", "b"], at: 2 },
		friends: { ids: [3, 4], at: 3 },
	}

	assert.deepEqual(readState("kept:1", kept), kept)
	assert.deepEqual(readState("kept:1", { ...kept, names: { list: ["a", 5], at: 2 } }), {
		bio: kept.bio,
		friends: kept.friends,
	})
	assert.deepEqual(readState("kept:1", { bio: { text: "", at: 1 } }), {})
	assert.equal(readState("kept:1", "text"), undefined)
	assert.deepEqual(readState("keptPass", { owner: 9, friends: [1, 2], next: 1, at: 5 }), {
		owner: 9,
		friends: [1, 2],
		next: 1,
		at: 5,
	})
	assert.equal(readState("keptPass", { owner: 9, friends: [1], at: 5 }), undefined)
	assert.equal(
		readState("keptPass", { friends: [1, 2], next: 1, at: 5 }),
		undefined,
		"a round from before owners",
	)
})

test("a hidden friend list reads back as a change and as a flag", () => {
	const event = {
		id: 1,
		userId: 5,
		at: 9,
		kind: "profileChanged",
		field: "friendsHidden",
		before: false,
		after: true,
	}

	assert.deepEqual(definedOnly(must(readEvent(event))), event)
	assert.equal(readState("friendsHidden:5", true), true)
	assert.equal(readState("friendsHidden:5", "yes"), undefined)
})
