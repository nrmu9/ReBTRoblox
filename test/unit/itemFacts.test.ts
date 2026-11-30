import { test } from "node:test"
import assert from "node:assert/strict"
import {
	bundleOutfitId,
	emptyIndex,
	inventoryKey,
	mergePage,
	newHeads,
	ownedTimes,
	pageEntries,
	parseBundles,
	parseIndex,
	parseOwners,
	previousPrice,
	signature,
} from "@/features/itemFacts/parse"

const NOW = Date.parse("2026-11-29T12:00:00Z")

test("previous price only for off-sale items with a real price", () => {
	assert.deepEqual(previousPrice({ isOffSale: true, price: 31000, itemRestrictions: [] }, NOW), {
		price: 31000,
		endedAt: null,
	})
	assert.deepEqual(
		previousPrice({ isOffSale: true, price: 0 }, NOW),
		{ price: 0, endedAt: null },
		"was free",
	)
	assert.equal(previousPrice({ isOffSale: false, price: 90 }, NOW), null, "still on sale")
	assert.equal(previousPrice({ price: 90 }, NOW), null)
	assert.equal(previousPrice({ isOffSale: true }, NOW), null, "never sold on its own")
	assert.equal(previousPrice({ isOffSale: true, price: 1 }, NOW), null, "earned in an experience")
	assert.equal(previousPrice({ isOffSale: true, price: 7, itemRestrictions: ["Limited"] }, NOW), null)
	assert.equal(previousPrice({ isOffSale: true, price: 7, itemRestrictions: ["Collectible"] }, NOW), null)
	assert.equal(previousPrice(null, NOW), null)
})

test("a timed sale's end, only once it's past", () => {
	assert.equal(
		previousPrice({ isOffSale: true, price: 50, offSaleDeadline: "2026-10-31T00:00:00Z" }, NOW)?.endedAt,
		Date.parse("2026-10-31T00:00:00Z"),
	)
	assert.equal(
		previousPrice({ isOffSale: true, price: 50, offSaleDeadline: "2027-01-01T00:00:00Z" }, NOW)?.endedAt,
		null,
	)
	assert.equal(previousPrice({ isOffSale: true, price: 50, offSaleDeadline: "soon" }, NOW)?.endedAt, null)
})

test("bundles an asset comes in", () => {
	assert.deepEqual(
		parseBundles({
			data: [
				{ id: 192, name: "Korblox Deathspeaker", items: [] },
				{ id: 0, name: "bad" },
				{ id: 5, name: 3 },
			],
		}),
		[{ id: 192, name: "Korblox Deathspeaker" }],
	)
	assert.deepEqual(parseBundles({ data: [] }), [])
	assert.deepEqual(parseBundles(null), [])
})

test("friends who own it, a page at a time", () => {
	assert.deepEqual(
		parseOwners({ connections: [{ id: 1 }, { id: "2" }, { id: -3 }], totalCount: 9, cursor: "x" }),
		{
			ids: [1, 2],
			total: 9,
			cursor: "x",
		},
	)
	assert.deepEqual(parseOwners({ connections: [], totalCount: 0, cursor: "" }), {
		ids: [],
		total: 0,
		cursor: "",
	})
	assert.deepEqual(parseOwners({ connections: [{ id: 4 }] }), { ids: [4], total: 1, cursor: "" })
	assert.equal(parseOwners({ errors: [] }), null)
})

test("a bundle is known to the avatar inventory by its outfit", () => {
	assert.equal(
		bundleOutfitId({
			bundledItems: [
				{ id: 139607570, type: "Asset" },
				{ id: 131929437, type: "UserOutfit" },
			],
		}),
		131929437,
	)
	assert.equal(bundleOutfitId({ bundledItems: [{ id: 1, type: "Asset" }] }), null)
	assert.equal(bundleOutfitId(null), null)
})

const page = (items: { itemId: number; itemType?: number; time: string }[], field: string) => ({
	avatarInventoryItems: items.map((item) => ({
		itemId: item.itemId,
		itemCategory: { itemType: item.itemType ?? 1, itemSubType: 8 },
		[field]: item.time,
	})),
})

test("avatar inventory pages become times by item", () => {
	const entries = pageEntries(
		page(
			[
				{ itemId: 10, time: "2026-11-18T15:26:14.761Z" },
				{ itemId: 20, itemType: 2, time: "2026-05-17T04:34:36.865Z" },
				{ itemId: 30, time: "not a date" },
			],
			"acquisitionTime",
		),
		"recentAdded",
	)

	assert.deepEqual(entries, [
		{ key: "1:10", time: Date.parse("2026-11-18T15:26:14.761Z") },
		{ key: "2:20", time: Date.parse("2026-05-17T04:34:36.865Z") },
	])
	assert.deepEqual(
		pageEntries(
			page([{ itemId: 10, time: "2026-01-01T00:00:00Z" }], "acquisitionTime"),
			"recentEquipped",
		),
		[],
		"the other sort's field",
	)
})

test("a quick look stops where the last scan began", () => {
	const index = emptyIndex()
	const first = pageEntries(
		page(
			[
				{ itemId: 1, time: "2026-11-20T00:00:00Z" },
				{ itemId: 2, time: "2026-11-10T00:00:00Z" },
			],
			"lastEquipTime",
		),
		"recentEquipped",
	)

	assert.equal(mergePage(index, "recentEquipped", first, []), false)
	const heads = newHeads(first, [])
	assert.deepEqual(heads, first?.map(signature))

	// Item 2 was worn again; item 1 is where the last scan began.
	const later = pageEntries(
		page(
			[
				{ itemId: 2, time: "2026-11-25T00:00:00Z" },
				{ itemId: 1, time: "2026-11-20T00:00:00Z" },
				{ itemId: 3, time: "2026-01-01T00:00:00Z" },
			],
			"lastEquipTime",
		),
		"recentEquipped",
	)

	assert.equal(mergePage(index, "recentEquipped", later, heads), true)
	assert.deepEqual(ownedTimes(index, inventoryKey(1, 2)), {
		acquired: null,
		equipped: Date.parse("2026-11-25T00:00:00Z"),
	})
	assert.deepEqual(
		ownedTimes(index, inventoryKey(1, 3)),
		{ acquired: null, equipped: null },
		"not read past the stop",
	)
	assert.equal(newHeads(later, heads)[0], signature(later[0]!))
})

test("a stored index is only used when it's whole", () => {
	const index = emptyIndex()
	assert.equal(parseIndex(index), index)
	assert.equal(parseIndex({ times: {}, checkedAt: 0 }), null)
	assert.equal(parseIndex("nope"), null)
	assert.equal(parseIndex(undefined), null)
})
