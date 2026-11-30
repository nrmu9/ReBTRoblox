import { test } from "node:test"
import assert from "node:assert/strict"
import { withoutPublic, type HiddenGame } from "@/features/hiddenGames/lists"
import { endedByThem } from "@/features/activity/unfriendAlert"

const game = (universeId: number): HiddenGame => ({
	universeId,
	rootPlaceId: universeId * 10,
	name: `g${universeId}`,
})

test("hidden experiences are the ones the public list doesn't have", () => {
	assert.deepEqual(
		withoutPublic([game(1), game(2), game(3)], [2]).map((entry) => entry.universeId),
		[1, 3],
	)
})

test("nothing is hidden when every experience is public", () => {
	assert.deepEqual(withoutPublic([game(1), game(2)], [2, 1]), [])
	assert.deepEqual(withoutPublic([], []), [])
})

test("an experience with several created places shows once", () => {
	assert.deepEqual(
		withoutPublic([game(4), game(4), game(5)], []).map((entry) => entry.universeId),
		[4, 5],
	)
})

test("an unfriending you or a block of yours ended isn't put down to them", () => {
	assert.equal(endedByThem("you"), false)
	assert.equal(endedByThem("blockedByYou"), false)
	assert.equal(endedByThem("blockedYou"), true)
	assert.equal(endedByThem(null), true)
	assert.equal(endedByThem(undefined), true)
})
