import { test } from "node:test"
import assert from "node:assert/strict"
import { endpointOf, loadEndpoints } from "@/api"
import { isOwnInventory, madeByRoblox, parseItemLink, REMOVABLE_TYPES } from "@/features/inventory/removable"
import { toAssetId, toBadgeId } from "@/api/ids"

await loadEndpoints()

test("item links give the id and whether it's a badge", () => {
	assert.deepEqual(parseItemLink("https://www.roblox.com/catalog/607702162/Roblox-Baseball-Cap"), {
		id: 607702162,
		kind: "asset",
	})
	assert.deepEqual(parseItemLink("https://www.roblox.com/badges/2113327826610508"), {
		id: 2113327826610508,
		kind: "badge",
	})
	assert.deepEqual(parseItemLink("https://create.roblox.com/store/asset/123?assetType=Model"), {
		id: 123,
		kind: "asset",
	})
	assert.deepEqual(parseItemLink("https://www.roblox.com/library/456/Decal"), { id: 456, kind: "asset" })
	assert.equal(parseItemLink("https://www.roblox.com/games/86762452081116"), null)
	assert.equal(parseItemLink("https://www.roblox.com/game-pass/2345734"), null)
	assert.equal(parseItemLink("https://www.roblox.com/catalog/12abc"), null)
})

test("only the signed-in user's own inventory gets the tools", () => {
	assert.equal(isOwnInventory("/users/inventory", 5), true)
	assert.equal(isOwnInventory("/users/5/inventory", 5), true)
	assert.equal(isOwnInventory("/users/5/inventory/", 5), true)
	assert.equal(isOwnInventory("/de/users/5/inventory", 5), true)
	assert.equal(isOwnInventory("/users/6/inventory", 5), false)
	assert.equal(isOwnInventory("/users/5/profile", 5), false)
	assert.equal(isOwnInventory("/users/55/inventory", 5), false)
})

test("Roblox's own items and unremovable types are left alone", () => {
	assert.equal(madeByRoblox("https://www.roblox.com/users/1/profile"), true)
	assert.equal(madeByRoblox("https://www.roblox.com/users/12/profile"), false)
	assert.equal(madeByRoblox("https://www.roblox.com/groups/1"), false)
	assert.equal(REMOVABLE_TYPES.has(21), true)
	assert.equal(REMOVABLE_TYPES.has(13), true)
	assert.equal(REMOVABLE_TYPES.has(8), false)
	assert.equal(REMOVABLE_TYPES.has(9), false)
})

test("badges and assets are removed through their own endpoints", () => {
	assert.equal(
		endpointOf("inventory.deleteBadge").url({ badgeId: toBadgeId(7) }),
		"https://badges.roblox.com/v1/user/badges/7",
	)
	assert.equal(
		endpointOf("inventory.deleteAsset").url({ assetId: toAssetId(7) }),
		"https://inventory.roblox.com/v2/inventory/asset/7",
	)
})

test("a 200 that lists errors is a refusal", () => {
	const { parse } = endpointOf("inventory.deleteAsset")
	assert.equal(parse({}), true)
	assert.equal(parse({ errors: [{ code: 1 }] }), null)
	assert.equal(parse({ isValid: false }), null)
	assert.equal(parse({ errors: [] }), true)
})
