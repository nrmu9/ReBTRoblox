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
	isOutflow,
	MARKETPLACE,
	monthlyFlow,
	netOf,
	resolveRange,
	robuxFlowOf,
	robuxIn,
	sourcesOf,
	spendTreeOf,
	topListsOf,
	OTHER_EXPERIENCES,
	outTreeOf,
	readRange,
	dailyFlow,
	DAILY_DAYS,
	TREE_LIMIT,
	weekHours,
	type InsightsRange,
} from "@/features/spending/history"
import { SPEND_KINDS } from "@/features/spending/data"
import { EARN_KINDS } from "@/features/spending/earnData"
import { heatStep, niceTicks, squarify, valueScale } from "@/features/spending/insightsCharts"
import { changeText } from "@/features/spending/insightsDates"
import { MOVED_LABELS } from "@/features/spending/moveData"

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
		const last12 = resolveRange({ type: "last", months: 12 }, now, null)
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
	assert.deepEqual(insightsOf([], { type: "last", months: 12 }, Date.now()).years, [])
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

test("Robux flow in by each source and out by where they went, only experiences put together", () => {
	const game = (universeId: number, gameName: string) => ({ universeId, gameName })
	const records = [
		record("CurrencyPurchase", 0, 1000),
		record("PremiumStipend", 0, 450),
		record("Sale", 0, 70, { itemType: "GamePass" }),
		record("GroupPayout", 0, 300, { creatorId: 3, creatorType: "Group", creatorName: "Team" }),
		record("CurrencyTransfer", 0, 100),
		record("Returned", 0, 5),
		...Array.from({ length: 7 }, (_, index) =>
			record("Purchase", 1, 100 + index, game(index + 1, `Game ${index}`)),
		),
		record("Purchase", 1, 50, { itemName: "Hat" }),
		record("TradeRobux", 1, 30),
		record("DevEx", 1, 20),
		record("CurrencyTransferSent", 1, 10),
	]
	const flow = robuxFlowOf(records, { sources: 4, experiences: 3 })

	// The same sources as the list beside it, the smallest named under Other.
	assert.deepEqual(
		flow.sources.map((source) => [source.key, source.robux]),
		[
			["bought", 1000],
			["premium", 450],
			["GroupPayout", 300],
			["CurrencyTransfer", 100],
			["other", 75],
		],
	)
	assert.deepEqual(
		flow.sources.at(-1)!.parts!.map((part) => part.label),
		["Game Pass sales", MOVED_LABELS.Returned],
	)

	// DevEx and the like are never put under Other, however small.
	assert.deepEqual(
		flow.targets.map((target) => [target.target, target.label, target.robux]),
		[
			["other", OTHER_EXPERIENCES, 100 + 101 + 102 + 103],
			["experience", "Game 6", 106],
			["experience", "Game 5", 105],
			["experience", "Game 4", 104],
			["marketplace", MARKETPLACE, 50],
			["trades", "Trades", 30],
			["moved", "DevEx", 20],
			["moved", MOVED_LABELS.CurrencyTransferSent, 10],
		],
	)
	assert.equal(flow.targets[0]!.count, 4)
	assert.equal(flow.targets[0]!.parts!.length, 4)
	assert.deepEqual(flow.targets[1]!.link, { list: "experience", id: 7 })
	assert.equal(flow.net, 1925 - 721 - 110)

	// One past the limit isn't worth an Other of its own.
	assert.equal(robuxFlowOf(records.slice(0, 10), { sources: 4, experiences: 3 }).targets.length, 4)
	assert.deepEqual(robuxFlowOf([]), { sources: [], targets: [], net: 0 })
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

		for (const range of [{ type: "last", months: 12 }, { type: "all" }] as const) {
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

const MOVED_KINDS = Object.keys(MOVED_LABELS) as (keyof typeof MOVED_LABELS)[]

test("Every kind of transaction lands in the breakdowns, none left out or lost", () => {
	withTimeZone("UTC", () => {
		const at = local(2026, 5, 10)
		const records = [...SPEND_KINDS, ...EARN_KINDS, ...MOVED_KINDS].map((kind, index) =>
			record(kind, at, 10 + index, kind === "Sale" ? { itemType: "GamePass" } : {}),
		)
		const incoming = records.filter((entry) => !isOutflow(entry))
		const outgoing = records.filter(isOutflow)
		const total = (list: readonly { robux: number }[]) =>
			list.reduce((sum, entry) => sum + entry.robux, 0)

		// Robux in by where they came from, and out by where they went.
		assert.equal(total(sourcesOf(incoming)), total(incoming))
		assert.equal(total(destinationsOf(outgoing)), total(outgoing))
		const flow = robuxFlowOf(records)
		assert.equal(total(flow.sources), total(incoming))
		assert.equal(total(flow.targets), total(outgoing))
		assert.equal(outTreeOf(outgoing).robux, total(outgoing))
		assert.equal(total(outTreeOf(outgoing).children!), total(outgoing))

		const [month] = monthlyFlow(records, ["2026-05"])
		assert.equal(month!.spent + robuxIn(month!) + month!.out, total(records))

		// Each kind under its own name.
		assert.deepEqual(
			destinationsOf(outgoing)
				.map((entry) => entry.label)
				.toSorted(),
			[
				"Ads",
				"DevEx",
				"Purchases",
				"Roblox Select",
				"Sent to communities",
				"Sent to people",
				"Taken back by Roblox",
				"Trades",
			],
		)
		assert.deepEqual(
			sourcesOf(incoming)
				.map((entry) => entry.label)
				.toSorted(),
			[
				"Commissions",
				"Community Creator Rewards",
				"Community payouts",
				"Community subscription payouts",
				"Creator Rewards",
				"Creator Rewards audience expansion",
				"Creator Rewards daily engagement",
				"Earnings from trades",
				"Game Pass sales",
				"Given back by Roblox",
				"Immersive ads payouts",
				"Immersive ads payouts from communities",
				"Licensing payments",
				"Private server engagement payouts",
				"Publishing advance rebates",
				"Referral payouts",
				"Roblox Plus",
				"Roblox Select",
				"Robux bought",
				"Robux transfers received",
				"Subscription payouts",
			],
		)
	})
})

test("A stored range reads back, the old last 12 months too, and nonsense doesn't", () => {
	assert.deepEqual(readRange({ type: "last12" }), { type: "last", months: 12 })
	assert.deepEqual(readRange({ type: "last", months: 3 }), { type: "last", months: 3 })
	assert.deepEqual(readRange({ type: "month", month: "2026-02" }), { type: "month", month: "2026-02" })
	assert.deepEqual(readRange({ type: "year", year: 2024 }), { type: "year", year: 2024 })
	assert.deepEqual(readRange({ type: "custom", from: 1, to: 2 }), { type: "custom", from: 1, to: 2 })
	assert.equal(readRange({ type: "last", months: 5 }), null)
	assert.equal(readRange({ type: "month", month: "2026-13" }), null)
	assert.equal(readRange({ type: "custom", from: 2, to: 2 }), null)
	assert.equal(readRange("all"), null)
	assert.equal(readRange(null), null)
})

test("The last few months, one month and a picked stretch resolve to local days", () => {
	withTimeZone("America/New_York", () => {
		const now = local(2026, 11, 30, 10)
		const last3 = resolveRange({ type: "last", months: 3 }, now, null)
		assert.deepEqual([last3.from, last3.to], [local(2026, 9, 1, 0), local(2026, 12, 1, 0)])
		assert.deepEqual(last3.months, ["2026-09", "2026-10", "2026-11"])

		const march = resolveRange({ type: "month", month: "2026-03" }, now, null)
		assert.deepEqual(
			[march.from, march.to, march.months],
			[local(2026, 3, 1, 0), local(2026, 4, 1, 0), ["2026-03"]],
		)

		// A picked stretch keeps its own days, and every month it touches is charted.
		const picked = resolveRange(
			{ type: "custom", from: local(2026, 2, 20, 0), to: local(2026, 4, 3, 0) },
			now,
			null,
		)
		assert.deepEqual([picked.from, picked.to], [local(2026, 2, 20, 0), local(2026, 4, 3, 0)])
		assert.deepEqual(picked.months, ["2026-02", "2026-03", "2026-04"])

		// Never past this month.
		const ahead = resolveRange(
			{ type: "custom", from: local(2026, 11, 1, 0), to: local(2027, 3, 1, 0) },
			now,
			null,
		)
		assert.equal(ahead.to, local(2026, 12, 1, 0))
	})
})

test("Short ranges are charted a day at a time, across the clocks changing", () => {
	withTimeZone("Europe/London", () => {
		const from = local(2026, 3, 20, 0)
		const to = local(2026, 4, 5, 0)
		const days = dailyFlow(
			[
				record("Purchase", local(2026, 3, 29, 23, 30), 40),
				record("DevEx", local(2026, 3, 30, 1), 500),
				record("GroupPayout", local(2026, 4, 4, 9), 70),
				record("Purchase", local(2026, 4, 5, 9), 999),
			],
			from,
			to,
		)!

		assert.equal(days.length, 16)
		assert.equal(days[9]!.at, local(2026, 3, 29, 0))
		assert.deepEqual([days[9]!.spent, days[9]!.purchases], [40, 1])
		assert.equal(days[10]!.out, 500)
		assert.equal(days[15]!.earned, 70)
		assert.equal(
			days.reduce((sum, day) => sum + day.spent, 0),
			40,
		)

		assert.equal(
			dailyFlow([], local(2026, 1, 1, 0), local(2026, 1, 1 + DAILY_DAYS, 0))?.length,
			DAILY_DAYS,
		)
		assert.equal(dailyFlow([], local(2026, 1, 1, 0), local(2026, 1, 2 + DAILY_DAYS, 0)), null)
	})
})

test("The day grid shows a month or a picked stretch whole, and a long one's last 12 months", () => {
	withTimeZone("UTC", () => {
		const now = local(2026, 11, 30, 15)
		const month = dayGridOf([], { type: "month", month: "2026-02" }, now, null)
		assert.deepEqual([month.from, month.length, month.whole], [local(2026, 2, 1, 0), 28, true])

		const picked = dayGridOf(
			[],
			{ type: "custom", from: local(2026, 6, 3, 0), to: local(2026, 6, 13, 0) },
			now,
			null,
		)
		assert.deepEqual([picked.from, picked.length, picked.robux.length], [local(2026, 6, 3, 0), 10, 10])

		const long = dayGridOf(
			[],
			{ type: "custom", from: local(2021, 6, 3, 0), to: local(2024, 6, 13, 0) },
			now,
			null,
		)
		assert.equal(long.whole, false)
		assert.equal(long.from, local(2023, 7, 1, 0))
		assert.equal(long.length, daysBetweenUtc(local(2023, 7, 1, 0), local(2024, 6, 13, 0)))

		// All time over a short history is the whole of it.
		const all = dayGridOf([], { type: "all" }, now, local(2026, 9, 14))
		assert.deepEqual([all.from, all.whole], [local(2026, 9, 1, 0), true])
	})
})

const daysBetweenUtc = (from: number, to: number) => Math.round((to - from) / 864e5)

test("Everything that went out, as a tree: purchases as before, the rest by who got them", () => {
	const hat = { creatorId: 1, creatorType: "User" as const, creatorName: "Maker", itemName: "Hat" }
	const tree = outTreeOf([
		record("Purchase", 1, 100, hat),
		record("DevEx", 2, 5000),
		record("DevEx", 3, 3000),
		record("CurrencyTransferSent", 4, 200, { creatorId: 7, creatorType: "User", creatorName: "Pal" }),
		record("CurrencyTransferSent", 5, 50),
		record("TradeRobux", 6, 80),
	])

	assert.deepEqual(
		tree.children!.map((node) => [node.key, node.name, node.robux, node.count]),
		[
			["DevEx", "DevEx", 8000, 2],
			["CurrencyTransferSent", "Sent to people", 250, 2],
			["purchases", "Purchases", 100, 1],
			["trades", "Trades", 80, 1],
		],
	)
	const sent = tree.children![1]!
	assert.deepEqual(
		sent.children!.map((node) => [node.name, node.robux, node.link]),
		[
			["Pal", 200, { list: "creator", id: 7, type: "User" }],
			["Not named", 50, undefined],
		],
	)
	// DevEx has no one to break it down by.
	assert.equal(tree.children![0]!.children, undefined)
	assert.deepEqual(
		tree.children![2]!.children!.map((node) => node.name),
		["Maker"],
	)
})

test("Insights count what went out and the communities that paid, and compare the range's year", () => {
	withTimeZone("UTC", () => {
		const records = [
			record("Purchase", local(2025, 5, 1), 20),
			record("GroupPayout", local(2025, 6, 1), 900, {
				creatorId: 3,
				creatorType: "Group",
				creatorName: "Team",
			}),
			record("GroupPayout", local(2025, 7, 1), 100, {
				creatorId: 4,
				creatorType: "Group",
				creatorName: "Crew",
			}),
			record("DevEx", local(2025, 8, 1), 700),
			record("Purchase", local(2026, 8, 1), 50),
		]
		const range: InsightsRange = { type: "custom", from: local(2025, 1, 1, 0), to: local(2025, 12, 1, 0) }
		const insights = insightsOf(records, range, local(2026, 11, 30))

		assert.deepEqual([insights.out.robux, insights.out.count], [700, 1])
		assert.deepEqual(
			insights.payers.map((entry) => [entry.name, entry.robux]),
			[
				["Team", 900],
				["Crew", 100],
			],
		)
		assert.equal(insights.compare.current.year, 2025)
		assert.equal(insights.since, local(2025, 5, 1))
		assert.equal(insights.daily, null)
		assert.equal(insights.tree.children!.find((node) => node.key === "DevEx")?.robux, 700)
	})
})
