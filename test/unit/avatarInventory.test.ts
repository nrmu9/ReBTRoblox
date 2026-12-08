import { test } from "node:test"
import assert from "node:assert/strict"
import {
	filterItems,
	isFiltering,
	needsFacts,
	parseInventoryItem,
	parseItemFacts as fromItem,
	readCachedFacts,
	readCachedItem,
	sortItems,
	typeChoices,
	wornFirst,
	type InventoryItem,
	type InventoryQuery,
	type ItemFacts,
} from "@/features/avatar/inventory"
import { groupOfBundle, groupOfType } from "@/features/avatar/itemTypes"
import { arrayOf } from "@/api/check"
import { readCatalogItem } from "@/api/endpoints/catalog"
import { endpointOf, loadEndpoints } from "@/api"

await loadEndpoints()

const fromEntry = (json: unknown) => {
	const [entry] = endpointOf("avatar.inventory").parse({ avatarInventoryItems: [json] })?.items ?? []
	return entry ? parseInventoryItem(entry) : null
}

const query = (changes: Partial<InventoryQuery> = {}): InventoryQuery => ({
	text: "",
	type: "",
	show: "all",
	creator: "",
	...changes,
})

const asset = (id: number, name: string, assetTypeId: number): InventoryItem => ({
	id,
	name,
	kind: "Asset",
	assetTypeId,
})

const items = [
	asset(1, "Brown Hair", 41),
	asset(2, "Straight Blonde Hair", 41),
	asset(3, "Bloxxer", 2),
	asset(4, "Stylish Aviators", 42),
	{ id: 5, name: "Woman", kind: "Bundle", assets: [] } satisfies InventoryItem,
]

const facts = new Map<number, ItemFacts>([
	[1, { creator: "Roblox", limited: false, ugc: false, offsale: false }],
	[2, { creator: "SomeMaker", limited: false, ugc: true, offsale: true }],
	[3, { creator: "Roblox", limited: true, ugc: false, offsale: false }],
])

test("avatar-inventory entries become assets and bundles", () => {
	assert.deepEqual(
		fromEntry({ itemId: 7, itemName: "Cap", itemCategory: { itemType: 1, itemSubType: 8 } }),
		{ id: 7, name: "Cap", kind: "Asset", assetTypeId: 8 },
	)

	const bundle = fromEntry({
		itemId: 9,
		itemName: "Woman",
		itemCategory: { itemType: 2, itemSubType: 1 },
		outfitDetail: { assets: [{ id: 11, assetType: { id: 79, name: "DynamicHead" } }, { id: "bad" }] },
	})

	assert.equal(bundle?.kind, "Bundle")
	assert.deepEqual(bundle?.kind === "Bundle" ? bundle.assets : null, [
		{ id: 11, assetType: { id: 79, name: "DynamicHead" } },
	])
})

test("entries without an id or a known item type are dropped", () => {
	assert.equal(fromEntry({ itemName: "x", itemCategory: { itemType: 1, itemSubType: 8 } }), null)
	assert.equal(fromEntry({ itemId: 1, itemCategory: { itemType: 3, itemSubType: 1 } }), null)
	assert.equal(fromEntry("nope"), null)
})

test("cached items and facts read back as they were written", () => {
	const bundle = fromEntry({
		itemId: 9,
		itemName: "Woman",
		itemCategory: { itemType: 2, itemSubType: 1 },
		outfitDetail: { assets: [{ id: 11, assetType: { id: 79, name: "DynamicHead" } }] },
	})
	const stored: unknown = JSON.parse(
		JSON.stringify([...items.slice(0, 2), bundle, { id: 1, kind: "Asset" }]),
	)

	assert.deepEqual(arrayOf(stored, readCachedItem), [items[0], items[1], bundle])

	const pairs: unknown = JSON.parse(JSON.stringify([...facts, [4, { creator: "x" }]]))
	assert.deepEqual(new Map(arrayOf(pairs, readCachedFacts)), facts)
})

test("search matches every word, in any order and case", () => {
	const found = filterItems(items, query({ text: "hair BLONDE" }), facts)
	assert.deepEqual(
		found.map((item) => item.id),
		[2],
	)
})

test("type filters pick a group, one asset type or bundles", () => {
	const ids = (type: string) => filterItems(items, query({ type }), facts).map((item) => item.id)

	assert.deepEqual(ids("group:accessories"), [1, 2, 4])
	assert.deepEqual(ids("type:41"), [1, 2])
	assert.deepEqual(ids("group:clothing"), [3])
	assert.deepEqual(ids("bundles"), [5])
})

test("limited, UGC and off sale need catalog facts, which bundles never have", () => {
	const ids = (changes: Partial<InventoryQuery>) =>
		filterItems(items, query(changes), facts).map((item) => item.id)

	assert.deepEqual(ids({ show: "limited" }), [3])
	assert.deepEqual(ids({ show: "ugc" }), [2])
	assert.deepEqual(ids({ show: "offsale" }), [2])
	assert.deepEqual(ids({ show: "onsale" }), [1, 3])
	assert.deepEqual(ids({ creator: "maker" }), [2])
})

test("only the filters avatar-inventory can't answer ask for facts", () => {
	assert.equal(needsFacts(query({ text: "hair", type: "type:41" })), false)
	assert.equal(needsFacts(query({ creator: " x " })), true)
	assert.equal(needsFacts(query({ show: "ugc" })), true)
	assert.equal(isFiltering(query({ text: "   " })), false)
	assert.equal(isFiltering(query({ type: "bundles" })), true)
})

test("catalog details give the creator, limited, UGC and off sale", () => {
	const parseItemFacts = (json: unknown) => {
		const item = readCatalogItem(json)
		return item && fromItem(item)
	}

	assert.deepEqual(
		parseItemFacts({
			id: 1,
			creatorName: "Roblox",
			creatorType: "User",
			creatorTargetId: 1,
			itemRestrictions: [],
			priceStatus: "Off Sale",
			isOffSale: true,
		}),
		[1, { creator: "Roblox", limited: false, ugc: false, offsale: true }],
	)

	// A limited counts as resold rather than off sale, as RoValra does too.
	assert.deepEqual(
		parseItemFacts({
			id: 2,
			creatorName: "Group",
			creatorType: "Group",
			creatorTargetId: 1,
			itemRestrictions: ["Collectible"],
			isOffSale: true,
		})?.[1],
		{ creator: "Group", limited: true, ugc: true, offsale: false },
	)
})

test("name sort ignores case and orders numbers naturally; the others keep Roblox's order", () => {
	const named = [asset(1, "b", 8), asset(2, "A10", 8), asset(3, "a2", 8)]

	assert.deepEqual(
		sortItems(named, "name").map((item) => item.id),
		[3, 2, 1],
	)
	assert.deepEqual(
		sortItems(named, "recentAdded").map((item) => item.id),
		[1, 2, 3],
	)
})

test("type choices list only the types owned, under their group", () => {
	const choices = typeChoices(items)

	assert.deepEqual(choices.get("accessories"), [41, 42])
	assert.deepEqual(choices.get("clothing"), [2])
	assert.equal(choices.has("body"), false)
})

test("asset and bundle types fall under the five wearing groups", () => {
	assert.equal(groupOfType(8), "accessories")
	assert.equal(groupOfType(67), "clothing")
	assert.equal(groupOfType(79), "body")
	assert.equal(groupOfType(55), "animations")
	assert.equal(groupOfType(61), "emotes")
	assert.equal(groupOfType(92), "other")
	assert.equal(groupOfType(9999), "other")
	assert.equal(groupOfBundle("AnimationPack"), "animations")
	assert.equal(groupOfBundle("DynamicHead"), "body")
	assert.equal(groupOfBundle("Shoes"), "clothing")
})

test("recently worn puts worn items first, then the rest as they were added", () => {
	const worn = [asset(3, "Bloxxer", 2), asset(1, "Brown Hair", 41)]

	assert.deepEqual(
		wornFirst(worn, items).map((item) => item.id),
		[3, 1, 2, 4, 5],
	)
})
