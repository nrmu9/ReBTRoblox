import { test } from "node:test"
import assert from "node:assert/strict"
import { AssetType, CreatorType, creatorKey, ThumbnailState } from "@/api/enums"
import { thumbnails } from "@/api/endpoints/thumbnails"
import { AccessoryAssetTypeIds, LayeredClothingAssetTypeIds, WearableAssetTypeIds } from "@/engine/assetTypes"

test("creatorKey joins the type and id", () => {
	assert.equal(creatorKey(CreatorType.Group, 7), "Group:7")
	assert.equal(creatorKey(CreatorType.User, 1), "User:1")
})

test("a thumbnail state Roblox adds later reads as Error", () => {
	const read = thumbnails.of.parse({
		data: [
			{ targetId: 1, state: "Completed", imageUrl: "https://tr.rbxcdn.com/a" },
			{ targetId: 2, state: "Blocked", imageUrl: "" },
			{ targetId: 3, state: "SomethingNew", imageUrl: "" },
		],
	})

	assert.deepEqual(
		read?.map((thumb) => thumb.state),
		[ThumbnailState.Completed, ThumbnailState.Blocked, ThumbnailState.Error],
	)
})

test("asset type lists nest", () => {
	for (const id of LayeredClothingAssetTypeIds) {
		assert.ok(AccessoryAssetTypeIds.includes(id))
	}

	for (const id of AccessoryAssetTypeIds) {
		assert.ok(WearableAssetTypeIds.includes(id))
	}

	assert.ok(AccessoryAssetTypeIds.includes(AssetType.Hat))
	assert.ok(!AccessoryAssetTypeIds.includes(AssetType.Gear))
	assert.ok(WearableAssetTypeIds.includes(AssetType.DynamicHead))
})
