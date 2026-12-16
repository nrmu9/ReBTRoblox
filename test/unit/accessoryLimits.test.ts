import { test } from "node:test"
import assert from "node:assert/strict"
import { accessoryLimitsFunctions } from "@/pageWorld/accessoryLimits"
import { AssetType } from "@/api/enums"

Object.assign(globalThis, {
	window: globalThis,
	document: new EventTarget(),
	location: { pathname: "/my/avatar" },
})

interface Asset {
	id: number
	assetType: { id: number }
}

type AddAsset = (asset: Asset, worn: Asset[]) => Asset[]

/** Roblox's rules module in short: one of each type, the newest first. */
const defineRules = () => {
	const rules: { addAssetToAvatar?: AddAsset } = {}

	Object.defineProperty(rules, "addAssetToAvatar", {
		value: (asset: Asset, worn: Asset[]) => [
			asset,
			...worn.filter((other) => other.assetType.id !== asset.assetType.id),
		],
		enumerable: true,
		configurable: true,
	})

	assert.ok(rules.addAssetToAvatar)
	return rules.addAssetToAvatar
}

accessoryLimitsFunctions.removeAccessoryLimits()
const addAsset = defineRules()

let nextId = 1
const asset = (type: number): Asset => ({ id: nextId++, assetType: { id: type } })
const assets = (type: number, count: number) => Array.from({ length: count }, () => asset(type))
const removed = (added: Asset, worn: Asset[]) => {
	const result = addAsset(added, worn)
	assert.ok(result.includes(added))
	return worn.filter((other) => !result.includes(other))
}

test("ten accessories stay on and an eleventh takes the last one off", () => {
	const worn = assets(AssetType.Hat, 9)
	assert.deepEqual(removed(asset(AssetType.HairAccessory), worn), [])

	const full = [...worn, asset(AssetType.FaceAccessory)]
	assert.deepEqual(removed(asset(AssetType.Hat), full), [full[9]])
})

test("brows and lashes don't use up the accessory limit", () => {
	const worn = [
		...assets(AssetType.Hat, 9),
		asset(AssetType.EyebrowAccessory),
		asset(AssetType.EyelashAccessory),
	]

	assert.deepEqual(removed(asset(AssetType.NeckAccessory), worn), [])
	assert.deepEqual(removed(asset(AssetType.EyebrowAccessory), assets(AssetType.Hat, 10)), [])
})

test("new brows replace the old ones", () => {
	const brows = asset(AssetType.EyebrowAccessory)
	assert.deepEqual(removed(asset(AssetType.EyebrowAccessory), [brows, asset(AssetType.Hat)]), [brows])
})

test("hair and layered clothes share a limit of ten", () => {
	const worn = [...assets(AssetType.HairAccessory, 5), ...assets(AssetType.JacketAccessory, 5)]
	assert.deepEqual(removed(asset(AssetType.HairAccessory), worn), [worn[9]])
	assert.deepEqual(removed(asset(AssetType.Hat), worn), [])
})
