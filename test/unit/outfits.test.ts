import { test } from "node:test"
import assert from "node:assert/strict"
import { endpointOf } from "@/api"
import { lookUpdates, parseLook, parseOutfitItems, refusedAssets } from "@/features/avatar/outfits"
import { field } from "@/api/check"

const COLORS = {
	headColor: "FFCC99",
	torsoColor: "111111",
	rightArmColor: "FFCC99",
	leftArmColor: "FFCC99",
	rightLegColor: "FFCC99",
	leftLegColor: "FFCC99",
}

const SCALES = { height: 1, width: 1, head: 1, depth: 1, proportion: 0, bodyType: 0 }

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
			endpointOf("avatar.outfitItems").parse({
				assets: [
					{ id: 11844853, name: "Hard Hat", assetType: { id: 8, name: "Hat" } },
					{ id: 5, name: "No type" },
				],
			}) ?? { assets: [] },
		),
		[{ id: 11844853, name: "Hard Hat", assetTypeId: 8 }],
	)
})

test("v4 avatar and outfit models read the same, with scale or scales", () => {
	const fromOutfit = parseLook({
		assets: [{ id: 1, name: "Head" }, { id: 2, meta: { order: 3 } }, { id: -1 }],
		bodyColors: COLORS,
		scale: SCALES,
		playerAvatarType: "R6",
	})

	assert.deepEqual(fromOutfit, {
		bodyColors: COLORS,
		scales: SCALES,
		playerAvatarType: "R6",
		assets: [{ id: 1 }, { id: 2, meta: { order: 3 } }],
	})

	assert.deepEqual(parseLook({ assets: [], scales: SCALES })?.scales, SCALES)
	assert.equal(parseLook({ assets: [], bodyColors: { ...COLORS, headColor: "red" } })?.bodyColors, null)
	assert.equal(parseLook({ bodyColors: COLORS }), null)
})

test("an outfit goes on in the editor's order, the avatar type only when it changes", () => {
	const look = parseLook({
		assets: [{ id: 1 }],
		bodyColors: COLORS,
		scale: SCALES,
		playerAvatarType: "R6",
	})!
	const types = (current: Parameters<typeof lookUpdates>[1]) =>
		lookUpdates(look, current).map((update) => {
			const types = field(update, "updateTypes")
			return Array.isArray(types) ? types[0] : undefined
		})

	assert.deepEqual(types(null), ["UpdateBodyColors", "UpdateScales", "UpdateAvatarType", "UpdateAssets"])
	assert.deepEqual(types({ ...look, playerAvatarType: "R6" }), [
		"UpdateBodyColors",
		"UpdateScales",
		"UpdateAssets",
	])

	assert.deepEqual(lookUpdates(look, null)[3], {
		updateTypes: ["UpdateAssets"],
		avatarDefinition: { updateAvatarModel: { assets: [{ id: 1 }] } },
	})
})

test("refused assets come from any of the shapes Roblox answers with", () => {
	assert.deepEqual(refusedAssets({ success: true, invalidAssetIds: [4, "x"] }), [4])
	assert.deepEqual(refusedAssets({ invalidAssets: [{ id: 5 }, null] }), [5])
	assert.deepEqual(refusedAssets({ validation: { invalidAssets: [{ id: 6 }] } }), [6])
	assert.deepEqual(refusedAssets({ success: true }), [])
})
