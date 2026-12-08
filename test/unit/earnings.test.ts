import { test } from "node:test"
import assert from "node:assert/strict"
import { netRefunds, type SpendRecord } from "@/features/spending/data"
import {
	byBuyer,
	byItem,
	byPayer,
	bySaleExperience,
	bySource,
	holdFrom,
	isEarned,
	isGroupPayout,
	isIn,
	isReceived,
	mergeHold,
	parseEarnTypes,
	parseEarning as parseRecord,
	pendingSoon,
	readPendingPage as readRecords,
	type EarnKind,
} from "@/features/spending/earnData"
import { list } from "@/api/check"
import { readTransactionRecord } from "@/api/endpoints/transactions"

const USER = 10

// Read as the history endpoints read them, so a field the reader drops fails here.
const parseEarning = (raw: unknown, kind: EarnKind, userId: number) => {
	const record = readTransactionRecord(raw)
	return record && parseRecord(record, kind, userId)
}

const readPendingPage = (raw: unknown[], kind: EarnKind, readAt: number) =>
	readRecords(list(readTransactionRecord)(raw) ?? [], kind, readAt)
const HOUR = 60 * 60e3
const DAY = 24 * HOUR

// As Roblox's transaction history answers.
const RAW_SALE = {
	id: 0,
	idHash: "abcSale",
	transactionType: "Sale",
	created: "2026-11-20T10:00:00.000Z",
	isPending: true,
	agent: { id: 555, type: "User", name: "Buyer" },
	details: {
		id: 777,
		name: "Speed Coil",
		type: "GamePass",
		place: { placeId: 100, universeId: 200, name: "My Game" },
	},
	currency: { amount: 70, type: "Robux" },
	purchaseToken: null,
	transactionSubtype: null,
}

// From the alt's real history.
const RAW_TRANSFER = {
	id: 0,
	idHash: "0j84XRSIGb4AieXkXxkIKg",
	transactionType: "CurrencyTransfer",
	created: "2026-11-15T03:31:01.487Z",
	isPending: false,
	agent: { id: 1, type: "User", name: "Roblox" },
	details: {
		transferRequestId: "7024923506515247185",
		transferRole: "Receiver",
		senderTargetType: 1,
		senderTargetId: "864843843",
		receiverTargetType: 1,
		receiverTargetId: "10964548930",
		counterPartyName: "pwu_p",
	},
	currency: { amount: 100, type: "Robux" },
	purchaseToken: null,
	transactionSubtype: null,
}

test("A sale is read with its buyer as the agent", () => {
	assert.deepEqual(parseEarning(RAW_SALE, "Sale", USER), {
		userId: USER,
		id: "abcSale",
		kind: "Sale",
		at: Date.parse("2026-11-20T10:00:00.000Z"),
		robux: 70,
		itemId: 777,
		itemName: "Speed Coil",
		itemType: "GamePass",
		creatorId: 555,
		creatorType: "User",
		creatorName: "Buyer",
		universeId: 200,
		placeId: 100,
		gameName: "My Game",
	})
})

test("A transfer's sender comes from its details, not Roblox", () => {
	const record = parseEarning(RAW_TRANSFER, "CurrencyTransfer", USER)
	assert.equal(record?.creatorId, 864843843)
	assert.equal(record?.creatorType, "User")
	assert.equal(record?.creatorName, "pwu_p")
	assert.equal(record?.itemId, undefined)
	assert.equal(record?.robux, 100)
})

test("Robux going out or nothing at all isn't an earning", () => {
	assert.equal(
		parseEarning({ ...RAW_TRANSFER, currency: { amount: -100 } }, "CurrencyTransfer", USER),
		null,
	)
	assert.equal(parseEarning({ ...RAW_SALE, currency: { amount: 0 } }, "Sale", USER), null)
	assert.equal(parseEarning({ ...RAW_SALE, created: "never" }, "Sale", USER), null)
	assert.equal(parseEarning("nope", "Sale", USER), null)
})

test("Only the kinds the history has are scanned", () => {
	assert.deepEqual(
		parseEarnTypes({ HasSale: true, HasTransfer: true, HasPurchase: true, HasGroupPayout: false }),
		["Sale", "CurrencyTransfer"],
	)
	assert.deepEqual(parseEarnTypes({}), [])
	assert.equal(parseEarnTypes(null), null)
	assert.equal(parseEarnTypes([]), null)
})

const record = (fields: Partial<SpendRecord> & { robux: number }): SpendRecord => ({
	userId: USER,
	id: String(Math.random()),
	kind: "Sale",
	at: Date.parse("2026-01-01"),
	...fields,
})

const RECORDS = [
	record({
		robux: 100,
		itemId: 1,
		itemType: "GamePass",
		itemName: "A",
		creatorId: 9,
		creatorType: "User",
		creatorName: "Bob",
		universeId: 5,
		gameName: "G",
	}),
	record({
		robux: 50,
		itemId: 1,
		itemType: "GamePass",
		itemName: "A",
		creatorId: 8,
		creatorType: "User",
		creatorName: "Ann",
		universeId: 5,
		gameName: "G",
	}),
	record({
		robux: 30,
		itemId: 2,
		itemType: "Asset",
		itemName: "Hat",
		creatorId: 9,
		creatorType: "User",
		creatorName: "Bob",
	}),
	record({ kind: "GroupPayout", robux: 400, creatorId: 3, creatorType: "Group", creatorName: "Team" }),
	record({ kind: "CurrencyTransfer", robux: 100, creatorId: 7, creatorType: "User", creatorName: "Pal" }),
]

test("Earned and received are told apart", () => {
	assert.equal(RECORDS.filter(isEarned).length, 4)
	assert.equal(RECORDS.filter(isReceived).length, 1)
})

test("Sources split sales by what was sold", () => {
	assert.deepEqual(
		bySource(RECORDS.filter(isEarned)).map((source) => [source.label, source.robux, source.count]),
		[
			["Community payouts", 400, 1],
			["Game Pass sales", 150, 2],
			["Asset sales", 30, 1],
		],
	)
})

test("Revenue lists hold sales only", () => {
	const earned = RECORDS.filter(isEarned)
	assert.deepEqual(
		byItem(earned).map((entry) => [entry.list, entry.key, entry.itemType, entry.robux, entry.count]),
		[
			["item", "GamePass:1", "GamePass", 150, 2],
			["item", "Asset:2", "Asset", 30, 1],
		],
	)
	assert.deepEqual(
		byBuyer(earned).map((entry) => [entry.name, entry.robux]),
		[
			["Bob", 130],
			["Ann", 50],
		],
	)
	assert.deepEqual(
		bySaleExperience(earned).map((entry) => [entry.id, entry.robux]),
		[[5, 150]],
	)
	assert.equal(earned.filter((entry) => isIn(entry, "buyer", "User:9")).length, 2)
	assert.equal(earned.filter((entry) => isIn(entry, "item", "GamePass:1")).length, 2)
	assert.equal(earned.filter((entry) => isIn(entry, "experience", "5")).length, 2)
	// The payout's community isn't a buyer.
	assert.equal(earned.filter((entry) => isIn(entry, "buyer", "Group:3")).length, 0)
})

test("Community payouts are listed by the community that paid", () => {
	const payout = (creatorId: number, robux: number, at: number) =>
		record({
			kind: "GroupPayout",
			robux,
			at,
			creatorId,
			creatorType: "Group",
			creatorName: `Group ${creatorId}`,
		})
	const records = [
		...RECORDS,
		payout(3, 100, Date.parse("2026-02-01")),
		payout(8, 900, Date.parse("2026-03-01")),
		// Without the community, it can't be listed under one.
		record({ kind: "GroupPayout", robux: 50 }),
	]

	assert.deepEqual(
		byPayer(records).map((entry) => [entry.key, entry.name, entry.robux, entry.count]),
		[
			["Group:8", "Group 8", 900, 1],
			["Group:3", "Group 3", 500, 2],
		],
	)
	assert.equal(records.filter(isGroupPayout).length, 3)
	assert.equal(records.filter((entry) => isIn(entry, "community", "Group:3")).length, 2)
	// A sale bought by a community isn't a payout from it.
	const sale = record({ robux: 10, creatorId: 3, creatorType: "Group", itemId: 1, itemType: "GamePass" })
	assert.equal(isIn(sale, "community", "Group:3"), false)
})

test("A payout's community comes from the agent Roblox names", () => {
	const raw = {
		id: 0,
		idHash: "payout1",
		transactionType: "Group Payouts",
		created: "2026-11-01T10:00:00.000Z",
		isPending: false,
		agent: { id: 4, type: "Group", name: "Payers" },
		details: {},
		currency: { amount: 1200, type: "Robux" },
	}
	const parsed = parseEarning(raw, "GroupPayout", USER)!

	assert.deepEqual([parsed.creatorId, parsed.creatorType, parsed.creatorName], [4, "Group", "Payers"])
	assert.equal(isGroupPayout(parsed), true)
})

test("The hold is bounded by the oldest pending and the youngest released past it", () => {
	assert.deepEqual(
		holdFrom([
			{ age: 1 * DAY, pending: true },
			{ age: 2.5 * DAY, pending: true },
			// Released at once, so it says nothing.
			{ age: 2 * DAY, pending: false },
			{ age: 3.5 * DAY, pending: false },
			{ age: 9 * DAY, pending: false },
		]),
		{ min: 2.5 * DAY, max: 3.5 * DAY },
	)
	assert.deepEqual(holdFrom([{ age: DAY, pending: true }]), { min: DAY, max: null })
	assert.equal(holdFrom([{ age: DAY, pending: false }]), null)
})

test("Bounds narrow over reads, and start over when they disagree", () => {
	assert.deepEqual(mergeHold({ min: 2 * DAY, max: 5 * DAY }, { min: 3 * DAY, max: 6 * DAY }), {
		min: 3 * DAY,
		max: 5 * DAY,
	})
	assert.deepEqual(mergeHold({ min: 2 * DAY, max: null }, { min: DAY, max: 4 * DAY }), {
		min: 2 * DAY,
		max: 4 * DAY,
	})
	assert.deepEqual(mergeHold({ min: 6 * DAY, max: 7 * DAY }, { min: DAY, max: 2 * DAY }), {
		min: DAY,
		max: 2 * DAY,
	})
	assert.deepEqual(mergeHold(null, null), null)
})

test("Pending Robux are counted for the next 24 hours from the worked out hold", () => {
	const now = Date.parse("2026-11-29T12:00:00Z")
	const hold = { min: 2.5 * DAY, max: 3.5 * DAY }
	const entries = [
		// Due at 3 days old: in 6 hours.
		{ at: now - 3 * DAY + 6 * HOUR, robux: 10 },
		// Due in 20 hours.
		{ at: now - 3 * DAY + 20 * HOUR, robux: 20 },
		// Due in two days.
		{ at: now - DAY, robux: 40 },
		// Older than any hold seen: already released.
		{ at: now - 4 * DAY, robux: 1000 },
	]
	const soon = pendingSoon(entries, hold, now)

	assert.equal(soon.pending, 70)
	assert.equal(soon.robux, 30)
	assert.equal(soon.count, 2)
	assert.equal(soon.first, now + 6 * HOUR)
	assert.equal(soon.last, now + 20 * HOUR)
	assert.equal(soon.next, now + 6 * HOUR)
	assert.equal(soon.hold, 3 * DAY)

	const unknown = pendingSoon(entries, { min: DAY, max: null }, now)
	assert.equal(unknown.hold, null)
	assert.equal(unknown.robux, 0)
	assert.equal(unknown.pending, 1070)
})

test("A page of sales gives the pending ones and every age seen", () => {
	const readAt = Date.parse("2026-11-21T10:00:00.000Z")
	const page = readPendingPage(
		[RAW_SALE, { ...RAW_SALE, idHash: "x", isPending: false, created: "2026-11-10T10:00:00.000Z" }, null],
		"Sale",
		readAt,
	)

	assert.deepEqual(page.pending, [{ at: Date.parse(RAW_SALE.created), robux: 70 }])
	assert.deepEqual(page.seen, [
		{ age: DAY, pending: true },
		{ age: 11 * DAY, pending: false },
	])
})

test("Robux given back from a transfer that failed is a refund from whoever it was meant for", () => {
	const refund = parseEarning(
		{
			...RAW_TRANSFER,
			idHash: "refundHash",
			details: {
				...RAW_TRANSFER.details,
				transferRole: "SenderRefund",
				senderTargetId: String(USER),
				receiverTargetId: "4242",
				counterPartyName: "Friend",
			},
		},
		"CurrencyTransfer",
		USER,
	)

	assert.equal(refund?.refund, true)
	assert.equal(refund?.transferId, "7024923506515247185")
	assert.equal(refund?.creatorId, 4242)
	assert.equal(parseEarning(RAW_TRANSFER, "CurrencyTransfer", USER)?.refund, undefined)
})

test("Refunds come off the sends they give back, and aren't Robux received", () => {
	const sent = (id: string, robux: number, transferId?: string): SpendRecord => ({
		userId: USER,
		id,
		kind: "CurrencyTransferSent",
		at: 1,
		robux,
		...(transferId ? { transferId } : {}),
	})
	const back = (transferId: string, robux: number): SpendRecord => ({
		userId: USER,
		id: `r${transferId}`,
		kind: "CurrencyTransfer",
		at: 2,
		robux,
		transferId,
		refund: true,
	})
	const gift: SpendRecord = { userId: USER, id: "g", kind: "CurrencyTransfer", at: 3, robux: 100 }

	const netted = netRefunds([
		sent("a", 111, "t1"),
		back("t1", 111),
		sent("b", 500, "t2"),
		back("t2", 200),
		gift,
	])

	assert.deepEqual(
		netted.map((record) => [record.id, record.robux]),
		[
			["b", 300],
			["g", 100],
		],
	)
	assert.deepEqual(
		netted.filter(isReceived).map((record) => record.id),
		["g"],
	)

	const plain = [gift]
	assert.equal(netRefunds(plain), plain, "nothing to net is left as it was")
})
