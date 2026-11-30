import { test } from "node:test"
import assert from "node:assert/strict"
import {
	orderByRecent,
	parseRecentGames,
	recentGamesOf,
	shortCount,
	votePercent,
} from "@/features/home/continueOrder"

const ids = (items: number[], recent: number[], maxNew = Infinity) =>
	orderByRecent(
		items,
		(id) => id,
		recent,
		(id) => id,
		maxNew,
	)

test("the row follows the order you last played in", () => {
	assert.deepEqual(ids([1, 2, 3, 4], [3, 1, 4, 2]), [3, 1, 4, 2])
})

test("games the list doesn't have stay after it, in Roblox's order", () => {
	assert.deepEqual(ids([1, 2, 3, 4], [4, 2]), [4, 2, 1, 3])
})

test("games played since the row was drawn get a card, up to the limit", () => {
	assert.deepEqual(ids([1, 2], [9, 8, 7, 1], 2), [9, 8, 1, 2])
	assert.deepEqual(ids([1, 2], [9, 1], 0), [1, 2])
})

test("a game listed twice is placed once", () => {
	assert.deepEqual(ids([1, 2], [2, 2, 1]), [2, 1])
})

test("entries that aren't games keep their place after the games", () => {
	const items = [{ id: null }, { id: 5 }, { id: 6 }]
	const ordered = orderByRecent(
		items,
		(item) => item.id,
		[6, 5],
		() => null,
	)
	assert.deepEqual(
		ordered.map((item) => item.id),
		[6, 5, null],
	)
})

test("the Recently Visited list is read from the search page's answer", () => {
	const json = {
		sorts: [
			{ sortId: "Genres", games: [] },
			{
				sortId: "RecentlyVisited",
				games: [
					{
						universeId: 65241,
						rootPlaceId: 189707,
						name: "NDS",
						playerCount: 9392,
						totalUpVotes: 9,
						totalDownVotes: 1,
					},
					{ universeId: "bad", rootPlaceId: 1, name: "x" },
					{ universeId: 2, rootPlaceId: 3, name: "No counts" },
				],
			},
		],
	}

	assert.deepEqual(recentGamesOf(json), [
		{
			universeId: 65241,
			rootPlaceId: 189707,
			name: "NDS",
			playerCount: 9392,
			totalUpVotes: 9,
			totalDownVotes: 1,
		},
		{
			universeId: 2,
			rootPlaceId: 3,
			name: "No counts",
			playerCount: 0,
			totalUpVotes: 0,
			totalDownVotes: 0,
		},
	])
	assert.equal(recentGamesOf({ sorts: [] }), null)
	assert.equal(recentGamesOf(null), null)
	assert.equal(parseRecentGames("nope"), null)
})

test("cards show votes and players the way Roblox's do", () => {
	assert.equal(votePercent(9, 1), "90%")
	assert.equal(votePercent(0, 0), "--")
	assert.equal(shortCount(950), "950")
	assert.equal(shortCount(9392), "9.4K")
	assert.equal(shortCount(2023), "2K")
	assert.equal(shortCount(2_345_678), "2.3M")
})
