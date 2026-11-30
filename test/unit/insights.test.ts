import { test } from "node:test"
import assert from "node:assert/strict"
import type { SpendRecord } from "@/features/spending/data"
import {
	balanceHistory,
	balanceInRange,
	compareYears,
	cumulativeYear,
	dayGridOf,
	dayIndex,
	destinationsOf,
	dayStart,
	erasOf,
	flowOf,
	highlightsOf,
	insightsOf,
	MARKETPLACE,
	monthlyFlow,
	netOf,
	resolveRange,
	robuxFlowOf,
	robuxIn,
	sourcesOf,
	spendTreeOf,
	topListsOf,
	TREE_LIMIT,
	weekHours,
	type InsightsRange,
} from "@/features/spending/history"
import { heatStep, niceTicks, squarify, valueScale } from "@/features/spending/insightsCharts"
import { changeText } from "@/features/spending/insightsDates"

const withTimeZone = (zone: string, fn: () => void) => {
	const before = process.env["TZ"]
	process.env["TZ"] = zone

	try {
		fn()
	} finally {
		if (before === undefined) {
			delete process.env["TZ"]
		} else {
			process.env["TZ"] = before
		}
	}
}

let made = 0

const record = (
	kind: SpendRecord["kind"],
	at: number,
	robux: number,
	extra: Partial<SpendRecord> = {},
): SpendRecord => ({ userId: 1, id: `r${made++}`, kind, at, robux, ...extra })

/** A local time, read in whatever zone is set when it's called. */
const local = (year: number, month: number, day: number, hour = 12, minute = 0) =>
	new Date(year, month - 1, day, hour, minute).getTime()

test("Each kind moves the balance the way it should", () => {
	assert.equal(flowOf(record("Purchase", 0, 5)), "spent")
	assert.equal(flowOf(record("TradeRobux", 0, 5)), "spent")
	assert.equal(flowOf(record("CurrencyPurchase", 0, 5)), "bought")
	assert.equal(flowOf(record("PremiumStipend", 0, 5)), "premium")
	assert.equal(flowOf(record("Sale", 0, 5)), "earned")
	assert.equal(flowOf(record("TradeRobuxEarned", 0, 5)), "earned")
	assert.equal(flowOf(record("CurrencyTransfer", 0, 5)), "received")
	assert.equal(netOf(record("Purchase", 0, 5)), -5)
	assert.equal(netOf(record("GroupPayout", 0, 5)), 5)
})

test("DevEx, sent Robux and the like leave the balance; what Roblox gives back joins it", () => {
	assert.equal(flowOf(record("DevEx", 0, 5)), "out")
	assert.equal(flowOf(record("CurrencyTransferSent", 0, 5)), "out")
	assert.equal(flowOf(record("Returned", 0, 5)), "received")
	assert.equal(netOf(record("DevEx", 0, 5)), -5)
	assert.equal(netOf(record("Returned", 0, 5)), 5)

	// Paid out 3,000, cashed out 2,000, sent 500, bought 100: the line never dips below zero.
	const records = [
		record("GroupPayout", 1, 3000),
		record("DevEx", 2, 2000),
		record("CurrencyTransferSent", 3, 500),
		record("Purchase", 4, 100),
	]
	const history = balanceHistory(records, 400, 10)
	assert.equal(history.opening, 0)
	assert.equal(history.lowest, 0)

	assert.deepEqual(
		destinationsOf(records).map((entry) => [entry.label, entry.robux]),
		[
			["DevEx", 2000],
			["Sent to people", 500],
			["Purchases", 100],
		],
	)
})

test("The balance is walked back from now, a point at the end of each day", () => {
	withTimeZone("UTC", () => {
		const records = [
			record("CurrencyPurchase", local(2026, 1, 1), 400),
			record("Purchase", local(2026, 1, 1, 18), 100),
			record("Purchase", local(2026, 1, 3), 50),
			record("Sale", local(2026, 1, 5), 20),
		]
		const now = local(2026, 1, 10)
		const history = balanceHistory(records, 270, now)

		assert.deepEqual(history.points, [
			{ at: local(2026, 1, 1, 0), robux: 300 },
			{ at: local(2026, 1, 3, 0), robux: 250 },
			{ at: local(2026, 1, 5, 0), robux: 270 },
			{ at: local(2026, 1, 10, 0), robux: 270 },
		])
		assert.equal(history.opening, 0)
		assert.equal(history.lowest, 0)
	})
})

test("Sales still pending aren't in the balance yet, so they're skipped", () => {
	withTimeZone("UTC", () => {
		const saleAt = local(2026, 1, 9)
		const records = [
			record("Purchase", local(2026, 1, 2), 30),
			record("Sale", saleAt, 70),
			record("Sale", saleAt, 70),
		]
		// One of the two identical sales was released.
		const history = balanceHistory(records, 170, local(2026, 1, 10), {
			pending: [{ at: saleAt, robux: 70 }],
		})

		assert.equal(history.opening, 130)
		assert.deepEqual(
			history.points.map((point) => point.robux),
			[100, 170, 170],
		)
	})
})

test("History older than a cutoff is left out, and missing spending shows as a dip below zero", () => {
	withTimeZone("UTC", () => {
		const records = [
			record("Purchase", local(2025, 6, 1), 500),
			record("Purchase", local(2026, 1, 2), 30),
			record("CurrencyPurchase", local(2026, 1, 3), 80),
		]
		const cut = balanceHistory(records, 100, local(2026, 1, 10), { since: local(2026, 1, 1) })
		assert.equal(cut.points[0]!.at, local(2026, 1, 2, 0))
		assert.equal(cut.opening, 50)

		const whole = balanceHistory(records, 100, local(2026, 1, 10))
		assert.equal(whole.opening, 550)

		const missing = balanceHistory(
			[record("CurrencyPurchase", local(2026, 1, 3), 80)],
			20,
			local(2026, 1, 10),
		)
		assert.equal(missing.lowest, -60)
	})
})

test("Day boundaries are local, even on the night the clocks change", () => {
	withTimeZone("Europe/Warsaw", () => {
		// 29 March 2026 is 23 hours long there.
		const lateOnShortDay = local(2026, 3, 29, 23, 30)
		assert.equal(dayStart(lateOnShortDay), local(2026, 3, 29, 0))
		assert.equal(dayStart(local(2026, 3, 30, 0, 30)), local(2026, 3, 30, 0))

		const history = balanceHistory(
			[record("Purchase", lateOnShortDay, 10), record("Purchase", local(2026, 3, 30, 0, 30), 5)],
			85,
			local(2026, 3, 30, 12),
		)
		assert.deepEqual(
			history.points.map((point) => point.at),
			[local(2026, 3, 29, 0), local(2026, 3, 30, 0)],
		)
		assert.equal(history.opening, 100)
	})
})

test("Months are the local ones, not UTC's", () => {
	const at = Date.UTC(2026, 1, 1, 3)

	withTimeZone("America/New_York", () => {
		const [january, february] = monthlyFlow([record("Purchase", at, 25)], ["2026-01", "2026-02"])
		assert.equal(january!.spent, 25)
		assert.equal(february!.spent, 0)
	})

	withTimeZone("Asia/Tokyo", () => {
		const [january, february] = monthlyFlow([record("Purchase", at, 25)], ["2026-01", "2026-02"])
		assert.equal(january!.spent, 0)
		assert.equal(february!.spent, 25)
		assert.equal(february!.purchases, 1)
	})
})

test("Each month splits what came in by where it came from", () => {
	withTimeZone("UTC", () => {
		const [flow] = monthlyFlow(
			[
				record("Purchase", local(2026, 3, 1), 10),
				record("TradeRobux", local(2026, 3, 2), 5),
				record("CurrencyPurchase", local(2026, 3, 3), 400),
				record("PremiumStipend", local(2026, 3, 4), 450),
				record("Sale", local(2026, 3, 5), 7),
				record("CurrencyTransfer", local(2026, 3, 6), 3),
				record("Purchase", local(2026, 4, 1), 99),
			],
			["2026-03"],
		)
		assert.deepEqual(flow, {
			month: "2026-03",
			spent: 15,
			purchases: 1,
			bought: 400,
			premium: 450,
			earned: 7,
			received: 3,
			out: 0,
		})
		assert.equal(robuxIn(flow!), 860)
	})
})

test("Ranges cover whole local months up to this one", () => {
	withTimeZone("Australia/Sydney", () => {
		const now = local(2026, 11, 30, 10)
		const last12 = resolveRange({ type: "last12" }, now, null)
		assert.equal(last12.from, local(2025, 12, 1, 0))
		assert.equal(last12.to, local(2026, 12, 1, 0))
		assert.equal(last12.months.length, 12)
		assert.equal(last12.months[0], "2025-12")
		assert.equal(last12.months.at(-1), "2026-11")

		const thisYear = resolveRange({ type: "year", year: 2026 }, now, null)
		assert.equal(thisYear.months.length, 11)

		const pastYear = resolveRange({ type: "year", year: 2024 }, now, null)
		assert.deepEqual([pastYear.from, pastYear.to], [local(2024, 1, 1, 0), local(2025, 1, 1, 0)])
		assert.equal(pastYear.months.length, 12)

		const all = resolveRange({ type: "all" }, now, local(2019, 7, 15))
		assert.equal(all.months[0], "2019-07")
		assert.equal(all.months.length, 89)
	})
})

test("Two years line up by date, 29 February or not", () => {
	withTimeZone("UTC", () => {
		assert.equal(dayIndex(local(2024, 3, 1)), dayIndex(local(2025, 3, 1)))
		assert.equal(dayIndex(local(2024, 2, 29)), 59)
		assert.equal(dayIndex(local(2025, 12, 31)), 365)

		const purchases = [
			record("Purchase", local(2024, 2, 29), 10),
			record("Purchase", local(2025, 2, 28), 4),
			record("Purchase", local(2025, 3, 1), 6),
		]
		const leap = cumulativeYear(purchases, 2024, local(2026, 1, 1))
		const plain = cumulativeYear(purchases, 2025, local(2026, 1, 1))
		assert.equal(leap.days[58], 0)
		assert.equal(leap.days[59], 10)
		assert.equal(plain.days[59], 4)
		assert.equal(plain.days[60], 10)
		assert.equal(plain.through, 365)
	})
})

test("This year is compared with last year by the same date", () => {
	withTimeZone("UTC", () => {
		const purchases = [
			record("Purchase", local(2025, 1, 10), 100),
			record("Purchase", local(2025, 6, 1), 300),
			record("Purchase", local(2025, 12, 1), 1000),
			record("Purchase", local(2026, 2, 1), 150),
		]
		const compare = compareYears(purchases, 2026, local(2026, 6, 1, 20))
		assert.equal(compare.current.through, dayIndex(local(2026, 6, 1)))
		assert.equal(compare.robux, 150)
		assert.equal(compare.previousRobux, 400)

		const past = compareYears(purchases, 2025, local(2026, 6, 1))
		assert.equal(past.robux, 1400)
		assert.equal(past.previousRobux, 0)
	})
})

test("Top items count each one bought again together", () => {
	const machine = { itemId: 7, itemType: "DeveloperProduct", itemName: "Power Up Machine", universeId: 3 }
	const purchases = [
		...Array.from({ length: 165 }, (_, index) => record("Purchase", index, 25, machine)),
		record("Purchase", 0, 2000, {
			itemId: 9,
			itemType: "GamePass",
			itemName: "VIP",
			universeId: 3,
			creatorId: 4,
			creatorType: "User",
			creatorName: "Builder",
		}),
		record("Purchase", 0, 30, { itemId: 10, itemType: "Asset", itemName: "Hat" }),
	]
	const top = topListsOf(purchases, 2)

	assert.deepEqual(
		top.items.map((item) => [item.name, item.count, item.robux]),
		[
			["Power Up Machine", 165, 4125],
			["VIP", 1, 2000],
		],
	)
	assert.deepEqual(
		top.mostBought.map((item) => [item.name, item.count]),
		[["Power Up Machine", 165]],
	)
	assert.equal(top.experiences[0]!.robux, 6125)
	assert.equal(top.creators.length, 1)
	assert.deepEqual(
		top.types.map((type) => type.type),
		["DeveloperProduct", "GamePass"],
	)
})

test("Highlights find the biggest purchase, day and month", () => {
	withTimeZone("UTC", () => {
		const purchases = [
			record("Purchase", local(2026, 1, 5, 9), 50, { itemName: "Sword", gameName: "Arena" }),
			record("Purchase", local(2026, 1, 5, 21), 60),
			record("Purchase", local(2026, 2, 1), 100, { itemName: "Shield" }),
		]
		const months = monthlyFlow(purchases, ["2026-01", "2026-02", "2026-03"])
		const highlights = highlightsOf(purchases, months)

		assert.equal(highlights.biggest?.name, "Shield")
		assert.deepEqual(highlights.biggestDay, { at: local(2026, 1, 5, 0), robux: 110, count: 2 })
		assert.deepEqual(highlights.busiestMonth, { month: "2026-01", robux: 110, count: 2 })
		assert.equal(highlights.perMonth, 70)
		assert.equal(highlights.perPurchase, 70)
	})
})

test("The week grid uses local weekdays and hours", () => {
	const at = Date.UTC(2026, 10, 30, 23, 30)

	withTimeZone("Asia/Tokyo", () => {
		// 08:30 on Tuesday 1 December there.
		const week = weekHours([record("Purchase", at, 40)])
		assert.equal(week.count[1 * 24 + 8], 1)
		assert.equal(week.robux[1 * 24 + 8], 40)
		assert.equal(
			week.count.reduce((sum, count) => sum + count),
			1,
		)
	})
})

test("Robux in are listed by source, the biggest first", () => {
	const sources = sourcesOf([
		record("CurrencyPurchase", 0, 400),
		record("PremiumStipend", 0, 450),
		record("PremiumStipend", 0, 450),
		record("Sale", 0, 10, { itemType: "GamePass" }),
	])
	assert.deepEqual(
		sources.map((source) => [source.key, source.robux]),
		[
			["premium", 900],
			["bought", 400],
			["Sale:GamePass", 10],
		],
	)
})

test("The balance line in a range starts at the balance on its first day", () => {
	withTimeZone("America/Los_Angeles", () => {
		const day = (date: number) => local(2026, 3, date, 0)
		const history = {
			points: [
				{ at: day(10), robux: 5 },
				{ at: day(20), robux: 8 },
				{ at: day(30), robux: 3 },
			],
			opening: 2,
			lowest: 2,
		}
		assert.deepEqual(balanceInRange(history, day(15), day(31)), [
			{ at: day(15), robux: 5 },
			{ at: day(20), robux: 8 },
			{ at: day(30), robux: 3 },
		])
		assert.deepEqual(balanceInRange(history, day(21), day(29)), [{ at: day(21), robux: 8 }])

		// From the day before the history starts, at what it opened with.
		assert.deepEqual(balanceInRange(history, day(1), day(31)), [
			{ at: day(9), robux: 2 },
			...history.points,
		])
		assert.deepEqual(balanceInRange(history, day(10), day(31)), [
			{ at: day(10), robux: 2 },
			...history.points,
		])
	})
})

test("Insights keep to the range picked", () => {
	withTimeZone("UTC", () => {
		const records = [
			record("Purchase", local(2024, 5, 1), 10, { itemName: "Old" }),
			record("Purchase", local(2026, 5, 1), 20),
			record("Sale", local(2026, 6, 1), 5, { itemId: 1, itemType: "GamePass", itemName: "Pass" }),
		]
		const range: InsightsRange = { type: "year", year: 2026 }
		const insights = insightsOf(records, range, local(2026, 11, 30))

		assert.deepEqual(insights.years, [2024, 2025, 2026])
		assert.equal(insights.highlights.spent.robux, 20)
		assert.equal(insights.received.robux, 5)
		assert.equal(insights.first?.robux, 20)
		assert.equal(insights.sales, 1)
		assert.equal(insights.sold[0]?.name, "Pass")
		assert.equal(insights.months.length, 11)
	})
})

test("An empty history has no years to pick, so the tab can say it's empty", () => {
	assert.deepEqual(insightsOf([], { type: "last12" }, Date.now()).years, [])
})

test("Chart scales are round, and the heat steps start at one", () => {
	assert.deepEqual(niceTicks(0, 950), [0, 250, 500, 750, 1000])
	assert.deepEqual(niceTicks(-120, 300), [-200, 0, 200, 400])
	assert.deepEqual(valueScale(-120, 300), { ticks: [0, 200, 400], low: -200, high: 400 })
	assert.deepEqual(valueScale(-900, 300), { ticks: [-1000, -500, 0, 500], low: -1000, high: 500 })
	assert.deepEqual(valueScale(-1660, 580_000), {
		ticks: [0, 200_000, 400_000, 600_000],
		low: -2000,
		high: 600_000,
	})
	assert.equal(heatStep(0, 10), 0)
	assert.equal(heatStep(0.1, 10), 1)
	assert.equal(heatStep(10, 10), 5)
})

test("A range that doesn't exist fails the typecheck", () => {
	// @ts-expect-error not a range
	const wrong: InsightsRange = { type: "last13" }
	// @ts-expect-error a year range needs its year
	const noYear: InsightsRange = { type: "year" }
	assert.ok(wrong && noYear)
})

test("A year far ahead of the last reads as times as much, not a huge percent", () => {
	assert.equal(changeText(919907, 5094), "181 times as much as")
	assert.equal(changeText(250, 100), "2.5 times as much as")
	assert.equal(changeText(105, 100), "5% more than")
	assert.equal(changeText(60, 100), "40% less than")
	assert.equal(changeText(100, 100), "the same as")
	assert.equal(changeText(100, 0), "")
})

test("Robux flow in by how they came and out by where they went, the tail as Other", () => {
	const game = (universeId: number, gameName: string) => ({ universeId, gameName })
	const records = [
		record("CurrencyPurchase", 0, 1000),
		record("PremiumStipend", 0, 450),
		record("Sale", 0, 70, { itemType: "GamePass" }),
		record("CurrencyTransfer", 0, 100),
		record("Returned", 0, 5),
		...Array.from({ length: 7 }, (_, index) =>
			record("Purchase", 1, 100 + index, game(index + 1, `Game ${index}`)),
		),
		record("Purchase", 1, 50, { itemName: "Hat" }),
		record("TradeRobux", 1, 30),
		record("DevEx", 1, 20),
	]
	const flow = robuxFlowOf(records, 3)

	assert.deepEqual(
		flow.sources.map((source) => [source.key, source.robux]),
		[
			["bought", 1000],
			["premium", 450],
			["received", 105],
			["earned", 70],
		],
	)
	assert.deepEqual(
		flow.targets.map((target) => [target.target, target.label, target.robux]),
		[
			["experience", "Game 6", 106],
			["experience", "Game 5", 105],
			["experience", "Game 4", 104],
			["other", "Other", 100 + 101 + 102 + 103 + 50 + 30 + 20],
		],
	)
	assert.equal(flow.targets.at(-1)!.count, 7)
	assert.deepEqual(flow.targets[0]!.link, { list: "experience", id: 7 })
	assert.equal(flow.targets.at(-1)!.link, undefined)
	assert.equal(flow.net, 1625 - 721 - 100)

	// One past the limit isn't worth an Other of its own.
	assert.equal(robuxFlowOf(records.slice(0, 9), 3).targets.length, 4)
	assert.deepEqual(robuxFlowOf([], 3), { sources: [], targets: [], net: 0 })
})

test("Experience lanes keep to the top ones, a column per month of the range", () => {
	withTimeZone("UTC", () => {
		const months = ["2026-01", "2026-02", "2026-03"]
		const purchases = [
			record("Purchase", local(2026, 1, 3), 100, { universeId: 1, gameName: "Big" }),
			record("Purchase", local(2026, 3, 9), 50, { universeId: 1, gameName: "Big" }),
			record("Purchase", local(2026, 3, 10), 25, { universeId: 1, gameName: "Big" }),
			record("Purchase", local(2026, 2, 1), 60, { universeId: 2, gameName: "Small" }),
			record("Purchase", local(2026, 2, 1), 5, { universeId: 3, gameName: "Tiny" }),
			record("Purchase", local(2026, 2, 1), 500, { itemName: "Hat" }),
		]
		const lanes = erasOf(purchases, months, 2)

		assert.deepEqual(
			lanes.map((lane) => [lane.name, lane.months.map((month) => [month.robux, month.count])]),
			[
				[
					"Big",
					[
						[100, 1],
						[0, 0],
						[75, 2],
					],
				],
				[
					"Small",
					[
						[0, 0],
						[60, 1],
						[0, 0],
					],
				],
			],
		)
	})
})

test("The day grid is the picked year, or the last 12 months, up to today", () => {
	withTimeZone("UTC", () => {
		const now = local(2026, 11, 30, 15)
		const year = dayGridOf([], { type: "year", year: 2024 }, now, null)
		assert.equal(year.year, 2024)
		assert.equal(year.from, local(2024, 1, 1, 0))
		assert.equal(year.length, 366)
		assert.equal(year.robux.length, 366)

		const thisYear = dayGridOf([], { type: "year", year: 2026 }, now, null)
		assert.equal(thisYear.length, 365)
		assert.equal(thisYear.robux.length, 334)

		for (const range of [{ type: "last12" }, { type: "all" }] as const) {
			const grid = dayGridOf([], range, now, null)
			assert.equal(grid.year, null)
			assert.equal(grid.from, local(2025, 12, 1, 0))
			assert.equal(grid.robux.length, 365)
		}
	})
})

test("Day grid days are local, even across the night the clocks change", () => {
	withTimeZone("Europe/London", () => {
		const now = local(2026, 4, 2, 12)
		const purchases = [
			record("Purchase", local(2026, 3, 28, 23, 30), 10),
			record("Purchase", local(2026, 3, 29, 0, 30), 20),
			record("Purchase", local(2026, 3, 30, 23, 59), 30),
		]
		const grid = dayGridOf(purchases, { type: "year", year: 2026 }, now, null)
		const index = dayIndex(local(2026, 3, 28)) - 1
		assert.deepEqual(grid.robux.slice(index, index + 3), [10, 20, 30])
		assert.equal(grid.robux.length, index + 6)
	})
})

test("Streaks are the longest runs with and without a purchase, from when the history starts", () => {
	withTimeZone("UTC", () => {
		const now = local(2026, 1, 31, 12)
		const day = (date: number) => local(2026, 1, date, 0)
		const purchases = [3, 4, 5, 9, 10, 25].map((date) => record("Purchase", local(2026, 1, date), 10))
		const grid = dayGridOf(purchases, { type: "year", year: 2026 }, now, local(2026, 1, 2))

		assert.deepEqual(grid.spending, { from: day(3), to: day(5), days: 3 })
		assert.deepEqual(grid.resting, { from: day(11), to: day(24), days: 14 })

		// Before the history starts isn't a break.
		const late = dayGridOf(purchases, { type: "year", year: 2026 }, now, local(2026, 1, 25))
		assert.deepEqual(late.resting, { from: day(26), to: day(31), days: 6 })
		assert.equal(dayGridOf([], { type: "year", year: 2026 }, now, null).spending, null)
	})
})

test("The spending tree goes creator, experience, item, with a long tail under Other", () => {
	const creator = {
		creatorId: 1,
		creatorType: "Group",
		creatorName: "Studio",
		universeId: 5,
		gameName: "Game",
	} as const
	const purchases = [
		record("Purchase", 2, 100, { ...creator, itemId: 1, itemType: "GamePass", itemName: "VIP" }),
		record("Purchase", 3, 25, { ...creator, itemId: 2, itemType: "DeveloperProduct", itemName: "Coins" }),
		record("Purchase", 4, 25, { ...creator, itemId: 2, itemType: "DeveloperProduct", itemName: "Coins" }),
		record("Purchase", 1, 40, { itemName: "Hat" }),
		...Array.from({ length: TREE_LIMIT + 2 }, (_, index) =>
			record("Purchase", 0, 1, {
				creatorId: 100 + index,
				creatorType: "User",
				creatorName: `Maker ${index}`,
				itemId: 100 + index,
				itemType: "Asset",
			}),
		),
	]
	const tree = spendTreeOf(purchases)
	const children = tree.children!

	assert.equal(tree.robux, 190 + TREE_LIMIT + 2)
	assert.equal(children.length, TREE_LIMIT)
	assert.deepEqual(
		children.slice(0, 2).map((node) => [node.key, node.name, node.robux]),
		[
			["Group:1", "Studio", 150],
			["creator:none", "Unknown creator", 40],
		],
	)

	const game = children[0]!.children![0]!
	assert.deepEqual([game.key, game.name], ["game:5", "Game"])
	assert.deepEqual(children[0]!.link, { list: "creator", id: 1, type: "Group" })
	assert.deepEqual(game.link, { list: "experience", id: 5 })
	assert.deepEqual(game.children![0]!.link, { list: "item", id: 1, itemType: "GamePass" })
	assert.equal(children[1]!.link, undefined)
	assert.deepEqual(
		game.children!.map((item) => [item.name, item.count, item.robux, item.children]),
		[
			["VIP", 1, 100, undefined],
			["Coins", 2, 50, undefined],
		],
	)
	assert.equal(children[1]!.children![0]!.name, MARKETPLACE)

	const other = children.at(-1)!
	assert.equal(other.other, true)
	assert.equal(other.robux, 5)
	assert.equal(other.children!.length, 5)
	assert.deepEqual(spendTreeOf([]), { key: "", name: "", robux: 0, count: 0 })
})

test("Squarified boxes fill the space in proportion, without long slivers", () => {
	const values = [6, 6, 4, 3, 2, 2, 1]
	const box = { x: 10, y: 20, width: 600, height: 400 }
	const rects = squarify(values, box)
	const total = values.reduce((sum, value) => sum + value)

	for (const [index, rect] of rects.entries()) {
		assert.ok(Math.abs(rect.width * rect.height - (values[index]! / total) * 240_000) < 1e-6)
		assert.ok(rect.x >= 10 - 1e-9 && rect.y >= 20 - 1e-9)
		assert.ok(rect.x + rect.width <= 610 + 1e-9 && rect.y + rect.height <= 420 + 1e-9)
		assert.ok(Math.max(rect.width / rect.height, rect.height / rect.width) < 3)
	}

	assert.deepEqual(squarify([0, 0], box), [
		{ x: 10, y: 20, width: 0, height: 0 },
		{ x: 10, y: 20, width: 0, height: 0 },
	])
	assert.equal(squarify([5, 0], box)[1]!.width, 0)
})

test("The root heat scale spreads small amounts out", () => {
	assert.equal(heatStep(25, 2700), 1)
	assert.equal(heatStep(450, 2700, "root"), 3)
	assert.equal(heatStep(2700, 2700, "root"), 5)
	assert.equal(heatStep(0, 2700, "root"), 0)
})
