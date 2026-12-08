import { test } from "node:test"
import assert from "node:assert/strict"
import {
	localSetEvent,
	onFirstAuthEvent,
	ownFriendActionEvent,
	purchaseClosedEvent,
	robloxFriendshipLiveEvent,
	robloxPresenceLiveEvent,
	robloxResponseEvent,
} from "@/platform/pageEvents"
import { adjustOpenEvent, avatarSearchWornEvent, updateBodyColorsEvent } from "@/features/avatar/pageEvents"
import { chatJumpDoneEvent } from "@/features/chat/chatSearchPanel"
import { inventoryListEvent } from "@/features/inventory/sort"
import { getServerRegionEvent } from "@/features/servers/serverHooks"

test("page events keep their arguments only when each one reads", () => {
	assert.deepEqual(getServerRegionEvent.read([1818, "job"]), [1818, "job"])
	assert.equal(getServerRegionEvent.read(["1818", "job"]), null)
	assert.equal(getServerRegionEvent.read([1818, "x".repeat(65)]), null)
	assert.equal(purchaseClosedEvent.read([1, "product", "12", -1]), null)
	assert.deepEqual(ownFriendActionEvent.read([0, "unfriend"]), [0, "unfriend"])
	assert.equal(ownFriendActionEvent.read([5, "poke"]), null)
	assert.equal(robloxResponseEvent.read(["https://evil.example/x", {}]), null)
	assert.deepEqual(updateBodyColorsEvent.read([]), [])
})

test("arguments that may be left out or null read as such", () => {
	assert.deepEqual(robloxPresenceLiveEvent.read([[], undefined]), [[], undefined])
	assert.equal(robloxPresenceLiveEvent.read([[], "x"]), null)
	assert.deepEqual(localSetEvent.read(["key", null]), ["key", null])
	assert.deepEqual(inventoryListEvent.read(["x", "yes"]), ["x", false])
	assert.deepEqual(chatJumpDoneEvent.read(["c", "m", "yes"]), ["c", "m", false])
	assert.deepEqual(onFirstAuthEvent.read([{ errors: [] }]), [null])
	assert.deepEqual(onFirstAuthEvent.read([{ id: 156, name: "builderman" }]), [156])
})

test("lists keep the items that read and drop the rest", () => {
	const worn = { id: 1, name: "Hat", assetTypeId: 8, assetTypeName: "Hat", meta: null }

	assert.deepEqual(adjustOpenEvent.read([[worn, { id: "2" }]]), [[worn]])
	assert.deepEqual(adjustOpenEvent.read(["no"]), [[]])
	assert.deepEqual(avatarSearchWornEvent.read([[1, "2", -3, 4]]), [[1, 4]])

	const friendship = { Type: "FriendshipCreated", EventArgs: { UserId1: 1, UserId2: 2 }, Extra: true }
	assert.deepEqual(robloxFriendshipLiveEvent.read([[friendship, { Type: "Other", EventArgs: {} }]]), [
		[{ Type: "FriendshipCreated", EventArgs: { UserId1: 1, UserId2: 2 } }],
	])
	assert.equal(
		robloxFriendshipLiveEvent.read([Array.from({ length: 51 }, () => friendship)]),
		null,
		"longer than Roblox sends",
	)
})
