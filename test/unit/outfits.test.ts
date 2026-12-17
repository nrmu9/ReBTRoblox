import { test } from "node:test"
import assert from "node:assert/strict"
import { endpointOf, loadEndpoints } from "@/api"
import { parseOutfitItems } from "@/features/avatar/outfits"

await loadEndpoints()

test("outfit lists keep entries with an id and a name", () => {
	const parse = endpointOf("avatar.outfits").parse

	assert.deepEqual(
		parse({
			data: [{ id: 24477597, name: "2015" }, { id: "x", name: "bad" }, { id: 3 }],
			paginationToken: "next",
		}),
		{ items: [{ id: 24477597, name: "2015" }], next: "next" },
	)
	assert.equal(parse(null), null)
})

test("outfit details give each item's type", () => {
	assert.deepEqual(
		parseOutfitItems(
			endpointOf("avatar.outfit").parse({
				assets: [
					{ id: 11844853, name: "Hard Hat", assetType: { id: 8, name: "Hat" } },
					{ id: 5, name: "No type" },
				],
				bodyColor3s: {},
			}) ?? { assets: [] },
		),
		[{ id: 11844853, name: "Hard Hat", assetTypeId: 8 }],
	)
})
