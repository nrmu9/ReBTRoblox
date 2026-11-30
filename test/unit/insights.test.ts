import { test } from "node:test"
import assert from "node:assert/strict"
import type { SpendRecord } from "@/features/spending/data"
import {
	balanceHistory,
	balanceInRange,
	compareYears,
	cumulativeYear,
	dayIndex,
	destinationsOf,
	dayStart,
	flowOf,
	highlightsOf,
	insightsOf,
	monthlyFlow,
	netOf,
	resolveRange,
	robuxIn,
	sourcesOf,
	topListsOf,
	weekHours,
	type InsightsRange,
} from "@/features/spending/history"
import { heatStep, niceTicks, valueScale } from "@/features/spending/insightsCharts"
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
		assert.equal(insights.first?.name, "Old")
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
