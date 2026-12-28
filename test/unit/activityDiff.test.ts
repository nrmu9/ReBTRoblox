import { test } from "node:test"
import assert from "node:assert/strict"
import { toUserId } from "@/api/ids"
import {
	addedTo,
	avatarHash,
	countNotShown,
	earnedSince,
	favoriteDiff,
	friendDiff,
	joinKept,
	mergeKept,
	newAtTop,
	profileChanges,
	readableList,
	takeTurn,
	unwatchedSnapshot,
	wearingDiff,
	type ProfileSnapshot,
} from "@/features/activity/diff"

const AVATAR_A =
	"https://tr.rbxcdn.com/30DAY-Avatar-0123456789ABCDEF0123456789ABCDEF-Png/150/150/Avatar/Png/noFilter"
const AVATAR_B =
	"https://tr.rbxcdn.com/30DAY-Avatar-FEDCBA9876543210FEDCBA9876543210-Png/150/150/Avatar/Png/noFilter"

const profile = (over: Partial<ProfileSnapshot> = {}): ProfileSnapshot => ({
	name: "builder",
	displayName: "Builder",
	description: "",
	isBanned: false,
	avatar: AVATAR_A,
	groups: {},
	...over,
})

test("friends hidden from a list are not seen as added or removed", () => {
	assert.deepEqual(friendDiff([1, 2, -1, -1], [2, 3, -1]), { added: [3], removed: [1] })
	assert.deepEqual(friendDiff([1, 2], [-1, -1]), { added: [], removed: [1, 2] })
})

test("the same list twice changes nothing, whatever its order", () => {
	assert.deepEqual(friendDiff([1, 2, 3], [3, 1, 2]), { added: [], removed: [] })
})

test("new followers at the top of a long list stop at the newest one seen before", () => {
	assert.deepEqual(newAtTop([5, 4, 3], [9, 8, 5, 4]), [9, 8])
	assert.deepEqual(newAtTop([5, 4, 3], [5, 4, 3]), [])
})

test("a top with nobody seen before says nothing, as the gap could hide anyone", () => {
	assert.deepEqual(newAtTop([5, 4, 3], [9, 8, 7]), [])
	assert.deepEqual(newAtTop([], [9, 8]), [])
})

test("an avatar is told apart by its hash, not the rest of the address", () => {
	assert.equal(avatarHash(AVATAR_A), "0123456789ABCDEF0123456789ABCDEF")
	assert.equal(avatarHash(AVATAR_A.replace("150/150", "420/420")), avatarHash(AVATAR_A))
	assert.equal(avatarHash(null), null)
})

test("each changed field is one change", () => {
	const changes = profileChanges(
		profile(),
		profile({ displayName: "Maker", description: "hi", isBanned: true }),
	)

	assert.deepEqual(
		changes.map((change) => change.field),
		["displayName", "description", "isBanned"],
	)
	assert.deepEqual(changes[0], { field: "displayName", before: "Builder", after: "Maker" })
})

test("a failed avatar render is not an avatar change", () => {
	assert.deepEqual(profileChanges(profile(), profile({ avatar: null })), [])
	assert.deepEqual(profileChanges(profile({ avatar: null }), profile()), [])
})

test("an avatar change lists what was put on and taken off, by name", () => {
	const before = profile({ wearing: [10, 11] })
	const after = profile({ avatar: AVATAR_B, wearing: [11, 12] })

	assert.deepEqual(wearingDiff(before, after), { added: [12], removed: [10] })
	assert.deepEqual(profileChanges(before, after, new Map([[12, "Red Cap"]])), [
		{
			field: "avatar",
			before: AVATAR_A,
			after: AVATAR_B,
			items: {
				added: [{ id: 12, name: "Red Cap" }],
				removed: [{ id: 10, name: "Item 10" }],
			},
		},
	])
})

test("what was worn is only compared when the avatar changed and both looks know it", () => {
	assert.equal(wearingDiff(profile({ wearing: [1] }), profile({ wearing: [2] })), null)
	assert.equal(wearingDiff(profile(), profile({ avatar: AVATAR_B, wearing: [2] })), null)

	const [change] = profileChanges(profile(), profile({ avatar: AVATAR_B, wearing: [2] }))
	assert.equal(change?.field, "avatar")
	assert.equal(change?.field === "avatar" ? change.items : undefined, undefined)
})

test("communities joined, left and ranked up", () => {
	const before = profile({
		groups: {
			1: { name: "Builders", role: "Member", rank: 1 },
			2: { name: "Racers", role: "Member", rank: 1 },
		},
	})
	const after = profile({
		groups: {
			1: { name: "Builders", role: "Admin", rank: 200 },
			3: { name: "Pilots", role: "Member", rank: 1 },
		},
	})

	assert.deepEqual(profileChanges(before, after), [
		{
			field: "groupRole",
			before: { id: 1, name: "Builders", role: "Member", rank: 1 },
			after: { id: 1, name: "Builders", role: "Admin", rank: 200 },
		},
		{ field: "groupJoined", after: { id: 3, name: "Pilots" } },
		{ field: "groupLeft", before: { id: 2, name: "Racers" } },
	])
})

test("a rank renumbered under the same role is not a promotion", () => {
	const before = profile({ groups: { 1: { name: "Builders", role: "Member", rank: 1 } } })
	const after = profile({ groups: { 1: { name: "Builders", role: "Member", rank: 5 } } })

	assert.deepEqual(profileChanges(before, after), [])
})

test("a role is not compared against an older snapshot that only kept names", () => {
	const before = profile({ groups: { 1: "Builders" } })
	const after = profile({ groups: { 1: { name: "Builders", role: "Admin", rank: 200 } } })

	assert.deepEqual(profileChanges(before, after), [])
})

test("a badge let back into the newest hundred is not new", () => {
	const badges = [{ id: 1 }, { id: 2 }, { id: 3 }]
	const awardedAt = new Map([
		[1, 5000],
		[2, 500],
	])

	// 3 was seen, 2 is older than the last look, so only 1 was earned since.
	assert.deepEqual(earnedSince(badges, [3], awardedAt, 1000), [{ id: 1 }])
})

test("a badge without an award date is not counted", () => {
	assert.deepEqual(earnedSince([{ id: 1 }], [], new Map(), 1000), [])
})

test("a favorites list read up to its cap logs additions only", () => {
	assert.deepEqual(favoriteDiff(["1", "2", "3"], ["4", "1", "2"]), { added: ["4"], removed: ["3"] })
	assert.deepEqual(
		favoriteDiff(["1", "2", "3"], ["4", "1", "2"], { nowCut: true }),
		{ added: ["4"], removed: [] },
		"3 was pushed out of the read, not unfavorited",
	)
})

test("older favorites sliding into a cut off list are not new", () => {
	const was = ["9", "8", "7"]

	assert.deepEqual(
		favoriteDiff(was, ["10", "9", "7", "6"], { wasCut: true, nowCut: true }),
		{ added: ["10"], removed: [] },
		"8 was unfavorited, which let 6 in",
	)
	assert.deepEqual(favoriteDiff(was, ["9", "7", "6"], { wasCut: true }), { added: [], removed: ["8"] })
	assert.deepEqual(addedTo(was, ["3", "2"], true), [], "nothing known in sight")
	assert.deepEqual(addedTo([7, 5], [7, 6, 5], true), [6], "a game made earlier but opened now")
	assert.deepEqual(addedTo([], [2, 1], false), [2, 1])
})

test("types take turns until each was read, then start over", () => {
	const all = ["a", "b", "c", "d", "e"]
	const first = takeTurn(all, 0, 2)
	const second = takeTurn(all, first.next, 2)
	const third = takeTurn(all, second.next, 2)

	assert.deepEqual([first.turn, second.turn, third.turn].flat(), all)
	assert.equal(third.next, 0)
	assert.deepEqual(takeTurn(all, 9, 2).turn, ["a", "b"], "after the list got shorter")
})

test("snapshots of people no longer watched are found, others kept", () => {
	const keep = new Set([1, 2])

	for (const kind of ["badges", "favorites", "follows", "friends", "profile"]) {
		assert.equal(unwatchedSnapshot(`${kind}:3`, keep), true, kind)
		assert.equal(unwatchedSnapshot(`${kind}:2`, keep), false, kind)
	}

	assert.equal(unwatchedSnapshot("game:3", keep), false)
	assert.equal(unwatchedSnapshot("watchChecks", keep), false)
	assert.equal(unwatchedSnapshot("friends:3:extra", keep), false)
})

test("a follow list hidden behind its count isn't read as everyone leaving", () => {
	assert.equal(readableList([], 40), null, "hidden, as UK accounts' lists are")
	assert.equal(readableList([-1, -1], 2), null, "everyone hidden from it")
	assert.deepEqual(readableList([5, -1, 7], 3), [5, 7], "some hidden")
	assert.deepEqual(readableList([], 0), [], "really empty")
	assert.equal(readableList(null, 3), null, "failed to load")
})

test("a friend count is logged only when the list didn't show the change", () => {
	assert.equal(countNotShown(10, 12, 2), false, "both new friends were in the list")
	assert.equal(countNotShown(10, 12, 0), true, "a hidden list showed nothing")
	assert.equal(countNotShown(10, 9, 1), true, "one hidden left as one visible joined")
	assert.equal(countNotShown(10, 12, null), true, "the list wouldn't load")
	assert.equal(countNotShown(10, 10, null), false, "no change")
	assert.equal(countNotShown(undefined, 12, null), false, "nothing to compare with yet")
})

test("a hidden bio, name list or friend list never replaces the saved one", () => {
	const ids = [1, 2].map(toUserId)
	const saved = mergeKept(undefined, { bio: "hi", names: ["old"], friends: ids }, 10)

	assert.deepEqual(saved, {
		bio: { text: "hi", at: 10 },
		names: { list: ["old"], at: 10 },
		friends: { ids, at: 10 },
	})
	assert.deepEqual(mergeKept(saved, { bio: "", names: [], friends: [] }, 20), saved)
	assert.deepEqual(mergeKept(saved, {}, 20), saved)
})

test("past usernames add up, newest first, and each part keeps when it was last seen", () => {
	const saved = mergeKept(undefined, { names: ["b", "a"] }, 10)
	const later = mergeKept(saved, { bio: "new", names: ["c", "b"] }, 20)

	assert.deepEqual(later.names, { list: ["c", "b", "a"], at: 20 })
	assert.deepEqual(later.bio, { text: "new", at: 20 })
	assert.deepEqual(mergeKept(later, { friends: [toUserId(5)] }, 30).names, later.names)
})

test("a restored backup keeps the newer copy of each part and adds up past usernames", () => {
	const here = {
		bio: { text: "now", at: 20 },
		names: { list: ["b"], at: 20 },
		friends: { ids: [toUserId(1)], at: 5 },
	}
	const backup = {
		bio: { text: "then", at: 10 },
		names: { list: ["a", "b"], at: 10 },
		friends: { ids: [toUserId(2)], at: 15 },
	}

	assert.deepEqual(joinKept(here, backup), {
		bio: here.bio,
		names: { list: ["b", "a"], at: 20 },
		friends: backup.friends,
	})
	assert.deepEqual(joinKept(undefined, backup), backup)
	assert.deepEqual(joinKept(here, {}), here)
})

test("a rename adds the old username to the saved ones", () => {
	const first = mergeKept(undefined, { name: "Old" }, 1)
	assert.deepEqual(first, { username: { name: "Old", at: 1 } }, "the first sight has nothing to compare")

	const renamed = mergeKept(first, { name: "New" }, 2)
	assert.deepEqual(renamed.names, { list: ["Old"], at: 2 })
	assert.deepEqual(renamed.username, { name: "New", at: 2 })

	const back = mergeKept(renamed, { name: "Old" }, 3)
	assert.deepEqual(back.names, { list: ["New"], at: 3 }, "the current name is never a past one")

	assert.deepEqual(mergeKept(renamed, { name: "New" }, 4).names, renamed.names)
})

test("a restored backup adds a username it last saw", () => {
	const here = { username: { name: "Now", at: 20 } }
	const backup = { username: { name: "Then", at: 10 }, names: { list: ["Older"], at: 10 } }

	assert.deepEqual(joinKept(here, backup), {
		username: here.username,
		names: { list: ["Then", "Older"], at: 10 },
	})
})
