import { test } from "node:test"
import assert from "node:assert/strict"
import {
	byCreator,
	byExperience,
	byItemType,
	byMonth,
	byYear,
	estimateMoney,
	inRange,
	itemTypeLabel,
	monthKey,
	monthsOfYear,
	newestFirst,
	parsePrices,
	parseTransaction as parseRecord,
	periodRange,
	priceOf,
	topItemsOf,
	totalOf,
	type SpendKind,
	type SpendRecord,
} from "@/features/spending/data"
import { readTransactionRecord } from "@/api/endpoints/transactions"

const USER = 10

// Read as the history endpoints read them, so a field the reader drops fails here.
const parseTransaction = (raw: unknown, kind: SpendKind, userId: number) => {
	const record = readTransactionRecord(raw)
	return record && parseRecord(record, kind, userId)
}

// As Roblox's transaction history answers, from a real one.
const RAW_PURCHASE = {
	id: 0,
	idHash: "D84scyWLHtXMUDexhOuhog",
	transactionType: "Purchase",
	created: "2026-11-15T03:31:18.899Z",
	isPending: false,
	agent: { id: 80254, type: "User", name: "Stickmasterluke" },
	details: {
		id: 2345734,
		name: "Yellow Compass",
		type: "GamePass",
		place: { placeId: 189707, universeId: 65241, name: "Natural Disaster Survival" },
	},
	currency: { amount: -60, type: "Robux" },
	purchaseToken: "269bed96-be65-40f0-8ec3-4684721dd55e",
	transactionSubtype: null,
}

test("A purchase is read into a record", () => {
	assert.deepEqual(parseTransaction(RAW_PURCHASE, "Purchase", USER), {
		userId: USER,
		id: "269bed96-be65-40f0-8ec3-4684721dd55e",
		kind: "Purchase",
		at: Date.parse("2026-11-15T03:31:18.899Z"),
		robux: 60,
		itemId: 2345734,
		itemName: "Yellow Compass",
		itemType: "GamePass",
		creatorId: 80254,
		creatorType: "User",
		creatorName: "Stickmasterluke",
		universeId: 65241,
		placeId: 189707,
		gameName: "Natural Disaster Survival",
	})
})

test("What a transaction lacks is left out, and what isn't one is dropped", () => {
	const bare = parseTransaction(
		{
			idHash: "abc",
			created: "2024-01-02T00:00:00Z",
			currency: { amount: 400 },
			details: null,
			agent: null,
		},
		"CurrencyPurchase",
		USER,
	)
	assert.deepEqual(bare, {
		userId: USER,
		id: "abc",
		kind: "CurrencyPurchase",
		at: Date.parse("2024-01-02T00:00:00Z"),
		robux: 400,
	})

	// No id, no date, no amount, not an object.
	assert.equal(
		parseTransaction({ ...RAW_PURCHASE, purchaseToken: null, idHash: "" }, "Purchase", USER),
		null,
	)
	assert.equal(parseTransaction({ ...RAW_PURCHASE, created: "never" }, "Purchase", USER), null)
	assert.equal(parseTransaction({ ...RAW_PURCHASE, currency: { amount: "60" } }, "Purchase", USER), null)
	assert.equal(parseTransaction(null, "Purchase", USER), null)

	// Robux coming back isn't spending, and Robux going out isn't buying them.
	assert.equal(parseTransaction({ ...RAW_PURCHASE, currency: { amount: 60 } }, "Purchase", USER), null)
	assert.equal(
		parseTransaction({ ...RAW_PURCHASE, currency: { amount: -400 } }, "CurrencyPurchase", USER),
		null,
	)

	// A creator of a kind not known keeps no creator at all.
	const odd = parseTransaction(
		{ ...RAW_PURCHASE, agent: { id: 5, type: "Robot", name: "X" } },
		"Purchase",
		USER,
	)
	assert.equal(odd?.creatorId, undefined)
	assert.equal(odd?.creatorName, undefined)
})

const at = (date: string) => new Date(date).getTime()

const purchase = (fields: Partial<SpendRecord> & { at: number; robux: number }): SpendRecord => ({
	userId: USER,
	id: String(Math.random()),
	kind: "Purchase",
	...fields,
})

const RECORDS = [
	purchase({
		at: at("2025-01-05T12:00"),
		robux: 100,
		creatorId: 1,
		creatorType: "User",
		creatorName: "Old Name",
		universeId: 7,
		gameName: "Game A",
		itemType: "GamePass",
	}),
	purchase({
		at: at("2025-01-20T12:00"),
		robux: 50,
		creatorId: 2,
		creatorType: "Group",
		creatorName: "Studio",
		universeId: 8,
		gameName: "Game B",
		itemType: "DeveloperProduct",
	}),
	purchase({
		at: at("2025-03-01T12:00"),
		robux: 25,
		creatorId: 1,
		creatorType: "User",
		creatorName: "New Name",
		itemType: "Asset",
	}),
	purchase({
		at: at("2026-02-10T12:00"),
		robux: 200,
		creatorId: 2,
		creatorType: "Group",
		creatorName: "Studio",
		universeId: 8,
		gameName: "Game B",
		placeId: 80,
		itemType: "GamePass",
	}),
]

test("Totals add up Robux and count purchases", () => {
	assert.deepEqual(totalOf(RECORDS), { robux: 375, count: 4 })
	assert.deepEqual(totalOf([]), { robux: 0, count: 0 })
})

test("Top items count repeat buys together, biggest first", () => {
	const buys = [
		purchase({ at: 1, robux: 60, itemName: "Power Up" }),
		purchase({ at: 2, robux: 80, itemName: "Balloon" }),
		purchase({ at: 3, robux: 60, itemName: "Power Up" }),
		purchase({ at: 4, robux: 5 }),
	]
	assert.deepEqual(topItemsOf(buys, 2), [
		{ name: "Power Up", robux: 120, count: 2 },
		{ name: "Balloon", robux: 80, count: 1 },
	])
	assert.equal(topItemsOf(buys, 5).at(-1)?.name, "Unknown item")
})

test("Newest first reverses a sorted history and sorts any other", () => {
	const timed = (times: number[]) =>
		times.map((time) => ({ ...RECORDS[0], id: String(time), at: time }) as SpendRecord)
	const sorted = timed([1, 2, 3])

	assert.deepEqual(
		newestFirst(sorted).map((record) => record.at),
		[3, 2, 1],
	)
	assert.deepEqual(
		sorted.map((record) => record.at),
		[1, 2, 3],
	)
	assert.deepEqual(
		newestFirst(timed([2, 3, 1])).map((record) => record.at),
		[3, 2, 1],
	)
})

test("Months group by local month, oldest first", () => {
	assert.equal(monthKey(at("2025-03-31T23:59")), "2025-03")
	assert.deepEqual(byMonth(RECORDS.toReversed()), [
		{ month: "2025-01", robux: 150, count: 2 },
		{ month: "2025-03", robux: 25, count: 1 },
		{ month: "2026-02", robux: 200, count: 1 },
	])

	const year = monthsOfYear(byMonth(RECORDS), 2025)
	assert.equal(year.length, 12)
	assert.deepEqual(year[0], { month: "2025-01", robux: 150, count: 2 })
	assert.deepEqual(year[1], { month: "2025-02", robux: 0, count: 0 })
})

test("Years run from the first with spending to the last asked for", () => {
	assert.deepEqual(byYear(byMonth(RECORDS), 2027), [
		{ year: 2025, robux: 175, count: 3 },
		{ year: 2026, robux: 200, count: 1 },
		{ year: 2027, robux: 0, count: 0 },
	])
	assert.deepEqual(byYear([], 2027), [])
})

test("A month or a year is a range of local time", () => {
	assert.deepEqual(periodRange("2025-12"), { from: at("2025-12-01T00:00"), to: at("2026-01-01T00:00") })
	assert.deepEqual(periodRange("2025"), { from: at("2025-01-01T00:00"), to: at("2026-01-01T00:00") })

	const { from, to } = periodRange("2025-01")
	assert.equal(inRange(RECORDS, from, to).length, 2)
	assert.equal(inRange(RECORDS).length, 4)
})

test("Creators are grouped by who they are, named as they are now, most spent first", () => {
	const creators = byCreator(RECORDS)
	assert.deepEqual(
		creators.map(({ key, name, robux, count }) => ({ key, name, robux, count })),
		[
			{ key: "Group:2", name: "Studio", robux: 250, count: 2 },
			{ key: "User:1", name: "New Name", robux: 125, count: 2 },
		],
	)
	assert.equal(creators[0]?.last, at("2026-02-10T12:00"))
})

test("Experiences leave out purchases made outside one", () => {
	const experiences = byExperience(RECORDS)
	assert.deepEqual(
		experiences.map(({ key, name, robux, count, placeId }) => ({ key, name, robux, count, placeId })),
		[
			{ key: "8", name: "Game B", robux: 250, count: 2, placeId: 80 },
			{ key: "7", name: "Game A", robux: 100, count: 1, placeId: undefined },
		],
	)
})

test("Each list's entries say which list they belong to", () => {
	assert.deepEqual(new Set(byCreator(RECORDS).map((entry) => entry.list)), new Set(["creator"]))
	assert.deepEqual(new Set(byExperience(RECORDS).map((entry) => entry.list)), new Set(["experience"]))
	assert.deepEqual(
		byCreator(RECORDS).map((entry) => entry.type),
		["Group", "User"],
	)
})

test("Item types are totalled and named for showing", () => {
	assert.deepEqual(byItemType(RECORDS)[0], { type: "GamePass", robux: 300, count: 2 })
	assert.equal(itemTypeLabel("DeveloperProduct"), "Developer Product")
	assert.equal(itemTypeLabel("GamePass"), "Game Pass")
})

// As premiumfeatures.roblox.com/v1/products answers, cut down.
const PRODUCTS = {
	products: [
		{
			robuxAmount: 500,
			premiumFeatureTypeName: "Robux",
			price: { amount: 4.99, currency: { currencyCode: "USD" } },
		},
		{
			robuxAmount: 1000,
			premiumFeatureTypeName: "Robux",
			price: { amount: 9.99, currency: { currencyCode: "USD" } },
		},
		{
			robuxAmount: 450,
			premiumFeatureTypeName: "Subscription",
			price: { amount: 4.99, currency: { currencyCode: "USD" } },
		},
		{
			robuxAmount: 0,
			premiumFeatureTypeName: "Robux",
			price: { amount: 1, currency: { currencyCode: "USD" } },
		},
	],
}

test("Prices are read from Roblox's products", () => {
	const prices = parsePrices(PRODUCTS)!
	assert.equal(prices.currency, "USD")
	assert.deepEqual(
		[...prices.packages],
		[
			[500, 4.99],
			[1000, 9.99],
		],
	)
	assert.deepEqual([...prices.premium], [[450, 4.99]])
	assert.equal(parsePrices({ products: [] }), null)
	assert.equal(parsePrices("nope"), null)
})

test("A package is priced as itself, or the nearest one close enough", () => {
	const { packages } = parsePrices(PRODUCTS)!
	assert.equal(priceOf(500, packages), 4.99)
	// 550 is a 500 package with bonus Robux.
	assert.equal(priceOf(550, packages), 4.99)
	assert.equal(priceOf(1100, packages), 9.99)
	assert.equal(priceOf(80, packages), null)
})

test("Money spent prices the Robux bought and the Premium months", () => {
	const robuxIn: SpendRecord[] = [
		{ userId: USER, id: "a", kind: "CurrencyPurchase", at: 1, robux: 500 },
		{ userId: USER, id: "b", kind: "CurrencyPurchase", at: 2, robux: 500 },
		{ userId: USER, id: "c", kind: "CurrencyPurchase", at: 3, robux: 80 },
		{ userId: USER, id: "d", kind: "PremiumStipend", at: 4, robux: 450 },
		...RECORDS,
	]
	const money = estimateMoney(robuxIn, parsePrices(PRODUCTS)!)

	assert.equal(money.currency, "USD")
	assert.equal(Math.round(money.total * 100), 1497)
	assert.equal(money.unpriced, 80)
	assert.deepEqual(
		money.lines.map(({ kind, each, count, price }) => ({
			kind,
			each,
			count,
			price: price && Math.round(price * 100),
		})),
		[
			{ kind: "CurrencyPurchase", each: 500, count: 2, price: 998 },
			{ kind: "CurrencyPurchase", each: 80, count: 1, price: null },
			{ kind: "PremiumStipend", each: 450, count: 1, price: 499 },
		],
	)
})

test("Premium months are priced as a package of their Robux when Roblox lists no plans", () => {
	const prices = parsePrices({
		products: PRODUCTS.products.filter((p) => p.premiumFeatureTypeName === "Robux"),
	})!
	const money = estimateMoney(
		[
			{ userId: USER, id: "a", kind: "PremiumStipend", at: 1, robux: 1000 },
			{ userId: USER, id: "b", kind: "PremiumStipend", at: 2, robux: 1000 },
		],
		prices,
	)
	assert.equal(prices.premium.size, 0)
	assert.equal(Math.round(money.total * 100), 1998)
	assert.equal(money.unpriced, 0)
})
