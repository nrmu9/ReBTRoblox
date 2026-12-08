import { test } from "node:test"
import assert from "node:assert/strict"
import { awarded, awardedByBadge, type Awarded } from "@/api/cache/awarded"
import { endpointOf, loadEndpoints } from "@/api"
import {
	badgeIdOfUrl,
	badgeStatRows,
	compareSummary,
	earnedDay,
	earnedLabel,
	earnedTitle,
} from "@/features/badges/earned"
import { toBadgeId, toUserId } from "@/api/ids"

await loadEndpoints()

test("badge links give their id, with or without a locale or a name, and other links none", () => {
	assert.equal(badgeIdOfUrl("/badges/2127715318/Welcome"), 2127715318)
	assert.equal(
		badgeIdOfUrl("https://www.roblox.com/badges/1692378235020272/Beat-Tix-Trader"),
		1692378235020272,
	)
	assert.equal(badgeIdOfUrl("/de/badges/5"), 5)
	assert.equal(badgeIdOfUrl("/badges/5?x=1"), 5)
	assert.equal(badgeIdOfUrl("/catalog/5/Hat"), null)
	assert.equal(badgeIdOfUrl("/info/roblox-badges#Builder"), null)
	assert.equal(badgeIdOfUrl("/users/5/inventory/#!/badges"), null)
	assert.equal(badgeIdOfUrl(""), null)
})

test("every badge asked about is answered, the ones Roblox left out as not earned", () => {
	const found = awardedByBadge(
		[toBadgeId(1), toBadgeId(2), toBadgeId(3)],
		[
			{ badgeId: toBadgeId(2), awardedDate: "2026-12-06T06:10:11Z" },
			{ badgeId: toBadgeId(9), awardedDate: "2020-01-01T00:00:00Z" },
		],
	)

	assert.deepEqual(
		[...found],
		[
			[1, false],
			[2, "2026-12-06T06:10:11Z"],
			[3, false],
		],
	)
})

test("earned dates read in local time, with the time and how long ago on hover", () => {
	const date = new Date(2026, 11, 6, 6, 10).toISOString()
	const now = new Date(2026, 11, 7, 12, 0).getTime()

	assert.equal(earnedDay(date), "Dec 6, 2026")
	assert.equal(earnedLabel(date), "Earned Dec 6, 2026")
	assert.equal(earnedTitle(date, "h:mm A", now), "Earned Dec 6, 2026, 6:10 AM (1 day ago)")
	assert.equal(earnedTitle(date, "HH:mm", now), "Earned Dec 6, 2026, 06:10 (1 day ago)")
})

test("a badge Roblox sent no date for still reads as earned", () => {
	assert.equal(earnedDay(""), "")
	assert.equal(earnedLabel(""), "Earned")
	assert.equal(earnedTitle("", "HH:mm"), "Earned")
})

test("the summary counts the badges someone has, and says nothing while some answers are missing", () => {
	const found = new Map<number, Awarded>([
		[1, "2026-12-06T06:10:11Z"],
		[2, false],
		[3, ""],
	])

	assert.equal(compareSummary("Builderman", found, 3), "Builderman has 2 of 3 badges")
	assert.equal(compareSummary("Builderman", found, 4), "")
	assert.equal(compareSummary("A", new Map([[1, false]]), 1), "A has 0 of 1 badge")
	assert.equal(
		compareSummary("A", new Map(Array.from({ length: 1200 }, (_, i) => [i, "x"])), 1200),
		"A has 1,200 of 1,200 badges",
	)
})

test("a badge page's stats are named as the game's list names them, rarity as Roblox words it", () => {
	assert.deepEqual(badgeStatRows({ wonYesterday: 118175, winRate: 0.244 }), [
		["Won Yesterday", "118,175"],
		["Rarity", "24.4% (Challenging)"],
	])
	assert.deepEqual(badgeStatRows({ wonYesterday: 0, winRate: 0.0004 }), [
		["Won Yesterday", "0"],
		["Rarity", "<0.1% (Impossible)"],
	])
	assert.deepEqual(badgeStatRows({ wonYesterday: null, winRate: null }), [])
})

test("badge details read the day's winners and the win rate", () => {
	const parse = endpointOf("badges.details").parse

	assert.deepEqual(
		parse({
			id: 7,
			name: "Welcome",
			created: "c",
			updated: "u",
			statistics: { pastDayAwardedCount: 4, awardedCount: 10, winRatePercentage: 0.05 },
		}),
		{
			id: 7,
			name: "Welcome",
			created: "c",
			updated: "u",
			awardedCount: 10,
			wonYesterday: 4,
			winRate: 0.05,
		},
	)
	assert.equal(parse({ id: 7 })?.winRate, null)
})

test("awarded dates are asked 100 at a time per person, and kept", async () => {
	const asked: string[] = []
	const original = globalThis.fetch

	globalThis.fetch = (async (url: string) => {
		const params = new URL(url).searchParams
		asked.push(`${new URL(url).pathname.split("/")[3]}:${params.get("badgeIds")!.split(",").length}`)
		const data = params
			.get("badgeIds")!
			.split(",")
			.map(Number)
			.filter((id) => id % 2 === 0)
			.map((badgeId) => ({ badgeId, awardedDate: "2026-01-01T00:00:00Z" }))
		return new Response(JSON.stringify({ data }), { status: 200 })
	}) as typeof fetch

	try {
		const ids = Array.from({ length: 150 }, (_, i) => toBadgeId(i + 1))
		const [first, other] = await Promise.all([
			awarded.getMany(toUserId(31), ids),
			awarded.getMany(toUserId(32), [toBadgeId(2), toBadgeId(3)]),
		])

		assert.deepEqual(asked.toSorted(), ["31:100", "31:50", "32:2"])
		assert.equal(first.size, 150)
		assert.equal(first.get(toBadgeId(2)), "2026-01-01T00:00:00Z")
		assert.equal(first.get(toBadgeId(3)), false)
		assert.deepEqual(
			[...other],
			[
				[2, "2026-01-01T00:00:00Z"],
				[3, false],
			],
		)

		assert.equal(await awarded.get(toUserId(31), toBadgeId(4)), "2026-01-01T00:00:00Z")
		assert.equal(asked.length, 3)
	} finally {
		globalThis.fetch = original
	}
})
