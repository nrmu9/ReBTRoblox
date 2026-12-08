import { test } from "node:test"
import assert from "node:assert/strict"
import {
	matchesSearch,
	parseDevProducts,
	parsePlaces,
	sortPlaces,
	sortProducts,
	type DevProduct,
	type UniversePlace,
} from "@/features/game/listSort"
import { endpointOf, loadEndpoints } from "@/api"
import { toPlaceId } from "@/api/ids"

await loadEndpoints()

const product = (
	id: number,
	name: string,
	price: number | null,
	created: string,
	forSale = true,
): DevProduct => ({
	id,
	name,
	price,
	forSale,
	iconId: 0,
	created: Date.parse(created),
	updated: Date.parse(created),
})

test("developer products are read from Roblox's answer, and broken entries dropped", () => {
	const read = (developerProducts: unknown[]) =>
		parseDevProducts(endpointOf("store.devProducts").parse({ developerProducts })?.items ?? null)

	const parsed = read([
		{
			ProductId: 91052155,
			Name: "530 Bucks",
			IconImageAssetId: 12208275062,
			PriceInRobux: 240,
			IsForSale: true,
			Created: "2017-08-07T03:47:09.41Z",
			Updated: "2023-01-20T00:28:27.62Z",
		},
		{ ProductId: 5, Name: "No price", PriceInRobux: null, IsForSale: false, IconImageAssetId: null },
		{ Name: "No id" },
		null,
	])

	assert.deepEqual(parsed, [
		{
			id: 91052155,
			name: "530 Bucks",
			price: 240,
			forSale: true,
			iconId: 12208275062,
			created: Date.parse("2017-08-07T03:47:09.41Z"),
			updated: Date.parse("2023-01-20T00:28:27.62Z"),
		},
		{ id: 5, name: "No price", price: null, forSale: false, iconId: 0, created: 0, updated: 0 },
	])

	assert.deepEqual(parseDevProducts(null), [])
})

test("places are read from Roblox's answer", () => {
	const read = (data: unknown[]) =>
		parsePlaces(endpointOf("develop.places").parse({ data, nextPageCursor: null })?.items ?? [])

	assert.deepEqual(
		read([
			{
				id: 1,
				name: "Lobby",
				isRootPlace: true,
				created: "2020-01-01T00:00:00Z",
				updated: "2021-01-01T00:00:00Z",
			},
			{ id: "2", name: "Bad id" },
		]),
		[
			{
				id: 1,
				name: "Lobby",
				isRoot: true,
				created: Date.parse("2020-01-01T00:00:00Z"),
				updated: Date.parse("2021-01-01T00:00:00Z"),
			},
		],
	)
})

test("a search matches names with every word in them, in any order and case", () => {
	assert.equal(matchesSearch("Gift Knobs 6000", "knobs gift"), true)
	assert.equal(matchesSearch("Gift Knobs 6000", "revive"), false)
	assert.equal(matchesSearch("Anything", "   "), true)
})

test("products sort by price with off sale ones last either way", () => {
	const products = [
		product(1, "B", 100, "2020-01-01"),
		product(2, "A", null, "2021-01-01"),
		product(3, "C", 5, "2022-01-01"),
		product(4, "D", 50, "2019-01-01", false),
	]
	const ids = (list: DevProduct[]) => list.map((entry) => entry.id)

	assert.deepEqual(ids(sortProducts(products, "priceLow")), [3, 1, 2, 4])
	assert.deepEqual(ids(sortProducts(products, "priceHigh")), [1, 3, 2, 4])
	assert.deepEqual(ids(sortProducts(products, "newest")), [3, 2, 1, 4])
	assert.deepEqual(ids(sortProducts(products, "oldest")), [4, 1, 2, 3])
	assert.deepEqual(ids(sortProducts(products, "name")), [2, 1, 3, 4])
	assert.deepEqual(ids(products), [1, 2, 3, 4])
})

test("names sort with numbers in order", () => {
	const products = [product(1, "Knobs 600", 1, "2020"), product(2, "Knobs 50", 1, "2020")]
	assert.deepEqual(
		sortProducts(products, "name").map((entry) => entry.name),
		["Knobs 50", "Knobs 600"],
	)
})

test("places keep Roblox's order by default, with the start place first", () => {
	const place = (id: number, isRoot: boolean, updated: number): UniversePlace => ({
		id: toPlaceId(id),
		name: `Place ${id}`,
		isRoot,
		created: id,
		updated,
	})
	const places = [place(1, false, 30), place(2, true, 10), place(3, false, 20)]

	assert.deepEqual(
		sortPlaces(places, "default").map((entry) => entry.id),
		[2, 1, 3],
	)
	assert.deepEqual(
		sortPlaces(places, "updated").map((entry) => entry.id),
		[1, 3, 2],
	)
	assert.deepEqual(
		sortPlaces(places, "created").map((entry) => entry.id),
		[3, 2, 1],
	)
})
