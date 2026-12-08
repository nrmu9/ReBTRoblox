import { test } from "node:test"
import assert from "node:assert/strict"
import type { SpendRecord } from "@/features/spending/data"
import { balanceHistory } from "@/features/spending/history"
import { reconcile, TOTALS_WINDOWS, type Totals } from "@/features/spending/reconcile"

const DAY = 24 * 60 * 60e3
const NOW = Date.UTC(2026, 11, 2, 0, 0)

let made = 0

const record = (kind: SpendRecord["kind"], at: number, robux: number): SpendRecord => ({
	userId: 1,
	id: `r${made++}`,
	kind,
	at,
	robux,
})

/** Roblox's totals answer: every total zero but the ones given. */
const totals = (given: Record<string, number> = {}): Record<string, unknown> => ({
	salesTotal: 0,
	purchasesTotal: 0,
	groupPayoutsTotal: 0,
	developerExchangeTotal: 0,
	adSpendTotal: 0,
	individualToGroupTotal: 0,
	csAdjustmentTotal: 0,
	pendingRobuxTotal: 0,
	incomingRobuxTransferTotal: 0,
	outgoingRobuxTransferTotal: 0,
	...given,
})

const valueOn = (history: ReturnType<typeof balanceHistory>, at: number) =>
	history.points.findLast((point) => point.at <= at)?.robux ?? history.opening

// A creator paid out by a community each month and cashing out right after, as on the account that showed it.
const month = (start: number) => [
	record("GroupPayout", start, 600_000),
	record("Purchase", start + 2 * DAY, 5_000),
	record("DevEx", start + 3 * DAY, 595_000),
]

test("A cash out not read yet sinks the whole line by it, until Roblox's totals stand in for it", () => {
	const read = [
		...month(NOW - 90 * DAY),
		...month(NOW - 60 * DAY),
		record("GroupPayout", NOW - 3 * 60 * 60e3, 250_000),
	]
	// The balance already has the cash out made an hour ago, which the history hasn't read.
	const balance = 0

	const stale = balanceHistory(read, balance, NOW)
	assert.equal(stale.lowest, -250_000)
	assert.equal(valueOn(stale, NOW - 50 * DAY), -250_000)

	const day = totals({ groupPayoutsTotal: 250_000, developerExchangeTotal: -250_000 })
	const fixed = reconcile(read, { Day: day, Week: day, Month: day }, NOW)
	assert.deepEqual(fixed.unread, [{ at: NOW, robux: -250_000 }])
	assert.ok("DevEx" in fixed.stale)
	assert.ok(!("GroupPayout" in fixed.stale))

	const line = balanceHistory(read, balance, NOW, { unread: fixed.unread })
	assert.equal(line.lowest, 0)
	assert.equal(valueOn(line, NOW - 50 * DAY), 0)
	assert.equal(valueOn(line, NOW - 59 * DAY), 600_000)
	assert.equal(line.opening, 0)
})

test("Each window's gap goes in the span it adds, at that span's newest end", () => {
	const read = [record("Purchase", NOW - 20 * DAY, 100)]
	const given: Totals = {
		Day: totals({ purchasesTotal: -10 }),
		Week: totals({ purchasesTotal: -30 }),
		Month: totals({ purchasesTotal: -130 }),
	}

	// The month's extra 100 is the purchase read 20 days ago, so only the day and the rest of the week are short.
	assert.deepEqual(reconcile(read, given, NOW), {
		unread: [
			{ at: NOW - TOTALS_WINDOWS.Day, robux: -20 },
			{ at: NOW, robux: -10 },
		],
		stale: { Purchase: "-10,-30,-30" },
	})
})

test("A history that has everything Roblox's totals have needs nothing put in", () => {
	const read = [
		record("Purchase", NOW - 2 * 60 * 60e3, 80),
		record("CurrencyTransferSent", NOW - 5 * DAY, 500),
		// Robux Roblox gave back from a transfer that didn't go through, which it nets against those sent.
		record("CurrencyTransfer", NOW - 4 * DAY, 200),
	]
	const given: Totals = {
		Day: totals({ purchasesTotal: -80 }),
		Week: totals({ purchasesTotal: -80, outgoingRobuxTransferTotal: -300 }),
		Month: totals({ purchasesTotal: -80, outgoingRobuxTransferTotal: -300 }),
	}

	assert.deepEqual(reconcile(read, given, NOW), { unread: [], stale: {} })
})

test("Sales aren't checked, as Roblox totals them when it releases them", () => {
	const day = totals({ salesTotal: 840 })
	assert.deepEqual(reconcile([], { Day: day, Week: day, Month: day }, NOW), { unread: [], stale: {} })
})

test("Payouts aren't checked while Roblox holds any Robux, which it totals on release", () => {
	const day = totals({ groupPayoutsTotal: 1000, pendingRobuxTotal: 50 })
	assert.deepEqual(reconcile([], { Day: day }, NOW), { unread: [], stale: {} })
})

test("A window Roblox didn't answer is left out, and the ones after it with it", () => {
	const given: Totals = { Day: totals({ purchasesTotal: -10 }) }
	assert.deepEqual(reconcile([], given, NOW).unread, [{ at: NOW, robux: -10 }])
	assert.deepEqual(reconcile([], {}, NOW), { unread: [], stale: {} })
})

test("A total Roblox stops sending isn't taken as zero", () => {
	const day = totals({ purchasesTotal: -10 })
	delete day["purchasesTotal"]
	assert.deepEqual(reconcile([], { Day: day }, NOW), { unread: [], stale: {} })
})

test("Pending sales stay out of the walk while totals stand in for unread Robux", () => {
	const saleAt = NOW - 2 * DAY
	const read = [record("Sale", saleAt, 70), record("Purchase", NOW - 10 * DAY, 100)]
	const line = balanceHistory(read, 100, NOW, {
		pending: [{ at: saleAt, robux: 70 }],
		unread: [{ at: NOW, robux: -50 }],
	})

	// 100 now, 150 before the unread 50 left, 250 before the purchase. The pending sale changes nothing.
	assert.equal(valueOn(line, NOW - DAY), 150)
	assert.equal(line.opening, 250)
})
