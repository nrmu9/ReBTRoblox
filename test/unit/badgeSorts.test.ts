import { test } from "node:test"
import assert from "node:assert/strict"
import {
	isBadgeSort,
	parseBadges as fromList,
	sortBadges,
	sortDate,
	type GameBadge,
} from "@/features/game/badgeSorts"
import { list } from "@/api/check"
import { readBadge } from "@/api/endpoints/badges"
import { toBadgeId } from "@/api/ids"

const parseBadges = (json: unknown[]) => fromList(list(readBadge)(json) ?? [])

const badge = (
	id: number,
	name: string,
	created: string,
	winRate: number,
	wonEver: number,
	wonYesterday = 0,
): GameBadge => ({
	id: toBadgeId(id),
	name,
	description: "",
	created: Date.parse(created),
	updated: Date.parse(created),
	winRate,
	wonYesterday,
	wonEver,
})

const BADGES = [
	badge(1, "Welcome", "2022-01-01", 0.5, 1000, 50),
	badge(2, "Hard one", "2023-01-01", 0.01, 10, 2),
	badge(3, "Old secret", "2021-01-01", 0, 500, 0),
	badge(4, "New secret", "2024-01-01", 0, 20, 0),
]

const ids = (list: GameBadge[]) => list.map((entry) => entry.id)

test("badges are read from Roblox's answer, preferring display names, and disabled ones dropped", () => {
	const parsed = parseBadges([
		{
			id: 5,
			name: "Raw",
			displayName: "Shown",
			description: "d",
			enabled: true,
			created: "2022-07-30T04:19:37.45+00:00",
			updated: "2022-08-09T17:49:54.4+00:00",
			statistics: { pastDayAwardedCount: 3, awardedCount: 9, winRatePercentage: 0.175 },
		},
		{ id: 6, name: "Off", enabled: false },
		{ id: "7", name: "Bad id" },
		null,
	])

	assert.equal(parsed.length, 1)
	assert.equal(parsed[0]?.name, "Shown")
	assert.equal(parsed[0]?.winRate, 0.175)
	assert.equal(parsed[0]?.wonEver, 9)
	assert.equal(parsed[0]?.created, Date.parse("2022-07-30T04:19:37.45+00:00"))
})

test("each sort orders the badges, the default keeping Roblox's order", () => {
	assert.deepEqual(ids(sortBadges(BADGES, "default")), [1, 2, 3, 4])
	// Ties in rarity go to the badge fewer people ever won.
	assert.deepEqual(ids(sortBadges(BADGES, "rarest")), [4, 3, 2, 1])
	assert.deepEqual(ids(sortBadges(BADGES, "easiest")), [1, 2, 3, 4])
	assert.deepEqual(ids(sortBadges(BADGES, "mostWon")), [1, 3, 4, 2])
	assert.deepEqual(ids(sortBadges(BADGES, "leastWon")), [2, 4, 3, 1])
	assert.deepEqual(ids(sortBadges(BADGES, "wonYesterday")), [1, 2, 3, 4])
	assert.deepEqual(ids(sortBadges(BADGES, "newest")), [4, 2, 1, 3])
	assert.deepEqual(ids(sortBadges(BADGES, "oldest")), [3, 1, 2, 4])
	assert.deepEqual(ids(sortBadges(BADGES, "name")), [2, 4, 3, 1])
})

test("owned first and last keep Roblox's order within each group", () => {
	const owned = new Set([3, 2])
	assert.deepEqual(ids(sortBadges(BADGES, "owned", owned)), [2, 3, 1, 4])
	assert.deepEqual(ids(sortBadges(BADGES, "notOwned", owned)), [1, 4, 2, 3])
})

test("sorting leaves the list it was given alone", () => {
	const list = [...BADGES]
	sortBadges(list, "newest")
	assert.deepEqual(ids(list), [1, 2, 3, 4])
})

test("saved sorts are checked, and date sorts name their date", () => {
	assert.equal(isBadgeSort("rarest"), true)
	assert.equal(isBadgeSort("toString"), false)
	assert.equal(isBadgeSort(3), false)
	assert.equal(sortDate("oldest"), "created")
	assert.equal(sortDate("updated"), "updated")
	assert.equal(sortDate("rarest"), null)
})
