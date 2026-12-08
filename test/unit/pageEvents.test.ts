import { test } from "node:test"
import assert from "node:assert/strict"
import { PAGE_EVENT_READERS as read } from "@/platform/pageEvents"

test("page events keep their arguments only when each one reads", () => {
	assert.deepEqual(read.getServerRegion([1818, "job"]), [1818, "job"])
	assert.equal(read.getServerRegion(["1818", "job"]), null)
	assert.equal(read.getServerRegion([1818, "x".repeat(65)]), null)
	assert.equal(read.purchaseClosed([1, "product", "12", -1]), null)
	assert.deepEqual(read.ownFriendAction([0, "unfriend"]), [0, "unfriend"])
	assert.equal(read.ownFriendAction([5, "poke"]), null)
	assert.equal(read.robloxResponse(["https://evil.example/x", {}]), null)
	assert.deepEqual(read.updateBodyColors([]), [])
})

test("arguments that may be left out or null read as such", () => {
	assert.deepEqual(read.robloxPresenceLive([[], undefined]), [[], undefined])
	assert.equal(read.robloxPresenceLive([[], "x"]), null)
	assert.deepEqual(read.localSet(["key", null]), ["key", null])
	assert.deepEqual(read.inventoryList(["x", "yes"]), ["x", false])
	assert.deepEqual(read.chatJumpDone(["c", "m", "yes"]), ["c", "m", false])
	assert.deepEqual(read.onFirstAuth([{ errors: [] }]), [null])
	assert.deepEqual(read.onFirstAuth([{ id: 156, name: "builderman" }]), [156])
})

test("lists keep the items that read and drop the rest", () => {
	const worn = { id: 1, name: "Hat", assetTypeId: 8, assetTypeName: "Hat", meta: null }

	assert.deepEqual(read.adjustOpen([[worn, { id: "2" }]]), [[worn]])
	assert.deepEqual(read.adjustOpen(["no"]), [[]])
	assert.deepEqual(read.avatarSearchWorn([[1, "2", -3, 4]]), [[1, 4]])

	const friendship = { Type: "FriendshipCreated", EventArgs: { UserId1: 1, UserId2: 2 }, Extra: true }
	assert.deepEqual(read.robloxFriendshipLive([[friendship, { Type: "Other", EventArgs: {} }]]), [
		[{ Type: "FriendshipCreated", EventArgs: { UserId1: 1, UserId2: 2 } }],
	])
	assert.equal(
		read.robloxFriendshipLive([Array.from({ length: 51 }, () => friendship)]),
		null,
		"longer than Roblox sends",
	)
})
