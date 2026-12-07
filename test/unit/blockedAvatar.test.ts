import { test } from "node:test"
import assert from "node:assert/strict"
import { blockedAvatarUrl, framingOf, readBlockedAvatarUrl, standInBlocked } from "@/util/blockedAvatar"

test("a stand-in names whose picture it stands for", () => {
	const url = blockedAvatarUrl("head", 2492963061)
	assert.ok(url.startsWith("data:image/gif;base64,"))
	assert.deepEqual(readBlockedAvatarUrl(url), { framing: "head", userId: 2492963061 })
	assert.deepEqual(readBlockedAvatarUrl(blockedAvatarUrl("body", 1)), { framing: "body", userId: 1 })
})

test("other images are not stand-ins", () => {
	assert.equal(readBlockedAvatarUrl("https://tr.rbxcdn.com/abc/150/150/AvatarHeadshot/Webp/noFilter"), null)
	assert.equal(readBlockedAvatarUrl("data:image/png;base64,AAAA#btr-blocked-avatar:head:1"), null)
	assert.equal(readBlockedAvatarUrl(blockedAvatarUrl("head", 1).replace(":1", ":0")), null)
})

test("only user pictures are redrawn", () => {
	assert.equal(framingOf("AvatarHeadShot"), "head")
	assert.equal(framingOf("AvatarHeadshot"), "head")
	assert.equal(framingOf("AvatarBust"), "head")
	assert.equal(framingOf("Avatar"), "body")
	assert.equal(framingOf("users/avatar-headshot"), "head")
	assert.equal(framingOf("GroupIcon"), null)
	assert.equal(framingOf("Asset"), null)
})

test("blocked answers become stand-ins, by what was asked or the request id", () => {
	const json = {
		data: [
			{ requestId: "a", targetId: 5, state: "Blocked", imageUrl: "" },
			{
				requestId: "6::AvatarHeadshot:150x150:webp:regular:::true:true",
				targetId: 6,
				state: "Blocked",
				imageUrl: "",
			},
			{ requestId: "7::GroupIcon:150x150:webp:regular", targetId: 7, state: "Blocked", imageUrl: "" },
			{
				requestId: "8::Avatar:720x720:webp:regular",
				targetId: 8,
				state: "Completed",
				imageUrl: "https://x",
			},
		],
	}

	standInBlocked(json, (id) => (id === "a" ? "Avatar" : undefined))

	assert.deepEqual(
		json.data.map((answer) => [answer.state, readBlockedAvatarUrl(answer.imageUrl)]),
		[
			["Completed", { framing: "body", userId: 5 }],
			["Completed", { framing: "head", userId: 6 }],
			["Blocked", null],
			["Completed", null],
		],
	)
})

test("odd answers are left alone", () => {
	for (const json of [null, {}, { data: null }, { data: [null, { state: "Blocked", targetId: "1" }] }]) {
		standInBlocked(json, () => "Avatar")
	}
})
