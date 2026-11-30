import { test } from "node:test"
import assert from "node:assert/strict"
import { ageCheckFrom, friendOrigin, mutualIds, readInsights } from "@/features/profile/socialFacts"

test("insights give where and when a friendship started, by user", () => {
	const byUser = readInsights({
		userInsights: [
			{
				targetUser: 156,
				profileInsights: [
					{ insightCase: 1, mutualFriendInsight: { mutualFriends: { 7: {} } } },
					{ insightCase: 2, friendRequestOriginInsight: { friendRequestOriginSource: 2 } },
					{
						insightCase: 4,
						friendshipAgeInsight: { friendsSinceDateTime: { seconds: 1700000000, nanos: 5 } },
					},
				],
			},
			{
				targetUser: "261",
				profileInsights: [
					{
						insightCase: 6,
						accountCreationDateInsight: { accountCreatedDateTime: { seconds: 1 } },
					},
				],
			},
		],
	})

	assert.deepEqual(byUser.get(156), { origin: 2, since: 1700000000000, mutual: [7] })
	assert.deepEqual(byUser.get(261), { origin: null, since: null, mutual: null }, "not a friend")
})

test("a malformed answer reads as nothing rather than throwing", () => {
	assert.equal(readInsights(null).size, 0)
	assert.equal(readInsights({ userInsights: "no" }).size, 0)

	const byUser = readInsights({
		userInsights: [
			{ targetUser: -1, profileInsights: [] },
			{ targetUser: 5, profileInsights: null },
			{
				targetUser: 6,
				profileInsights: [null, { insightCase: 2 }, { insightCase: 4, friendshipAgeInsight: {} }],
			},
		],
	})

	assert.deepEqual([...byUser.keys()], [6])
	assert.deepEqual(byUser.get(6), { origin: null, since: null, mutual: null })
})

test("known friend request sources are named, others are left unsaid", () => {
	assert.equal(friendOrigin(1)?.text, "Friended from search")
	assert.equal(friendOrigin(2)?.text, "Friended in an experience")
	assert.equal(friendOrigin(99), null)
	assert.equal(friendOrigin(null), null)
})

test("mutual friends keep the order of their list, once each", () => {
	assert.deepEqual(mutualIds([5, 3, 9, 3, 1], [1, 2, 3, 4, 5]), [5, 3, 1])
	assert.deepEqual(mutualIds([5, 3], []), [])
})

test("an age check reward owned is a yes, a hidden inventory an unknown", () => {
	assert.equal(ageCheckFrom([true]), true)
	assert.equal(ageCheckFrom([false, true]), true)
	assert.equal(ageCheckFrom([false, false]), false)
	assert.equal(ageCheckFrom([null]), null)
	assert.equal(ageCheckFrom([false, null]), null)
})

test("the friends in common are read from the mutual friends insight", () => {
	const byUser = readInsights({
		userInsights: [
			{
				targetUser: 7,
				profileInsights: [
					{
						insightCase: 1,
						mutualFriendInsight: { mutualFriends: { "11": {}, "12": {}, bad: {} } },
					},
				],
			},
		],
	})

	assert.deepEqual(byUser.get(7)?.mutual, [11, 12])
})
