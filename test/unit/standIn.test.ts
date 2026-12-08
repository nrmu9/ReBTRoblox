import { test } from "node:test"
import assert from "node:assert/strict"
import {
	blockedStandIn,
	kindName,
	PENDING_HANDOFF,
	pendingStandIn,
	readStandIn,
	standInAnswers,
	standInUrl,
	type StandIn,
} from "@/util/standIn"
import { toUserId } from "@/api/ids"

test("a stand-in names what it stands for", () => {
	const standIns: StandIn[] = [
		{ kind: "avatar", framing: "head", userId: toUserId(2492963061) },
		{ kind: "avatar", framing: "body", userId: toUserId(1) },
		{ kind: "outfit", outfitId: 42 },
		{ kind: "pending", type: "GameIcon", targetId: 7, size: "150x150", format: "Webp" },
	]

	for (const standIn of standIns) {
		const url = standInUrl(standIn)
		assert.ok(url.startsWith("data:image/gif;base64,"))
		assert.deepEqual(readStandIn(url), standIn)
	}
})

test("other images are not stand-ins", () => {
	assert.equal(readStandIn("https://tr.rbxcdn.com/abc/150/150/AvatarHeadshot/Webp/noFilter"), null)
	assert.equal(readStandIn("data:image/png;base64,AAAA#btr-stand-in:avatar:head:1"), null)
	assert.equal(readStandIn(standInUrl({ kind: "outfit", outfitId: 1 }).replace(":1", ":0")), null)
	assert.equal(readStandIn(standInUrl({ kind: "outfit", outfitId: 1 }) + "x"), null)
})

test("only avatars and outfits are drawn when blocked", () => {
	assert.deepEqual(blockedStandIn("AvatarHeadshot", 5), { kind: "avatar", framing: "head", userId: 5 })
	assert.deepEqual(blockedStandIn("AvatarBust", 5), { kind: "avatar", framing: "head", userId: 5 })
	assert.deepEqual(blockedStandIn("users/avatar", 5), { kind: "avatar", framing: "body", userId: 5 })
	assert.deepEqual(blockedStandIn("users/outfits", 5), { kind: "outfit", outfitId: 5 })
	assert.equal(blockedStandIn("GroupIcon", 5), null)
	assert.equal(blockedStandIn("Asset", 5), null)
})

test("pending stand-ins take only kinds and sizes that can be asked again", () => {
	assert.equal(kindName("places/gameicons"), "PlaceIcon")
	assert.deepEqual(pendingStandIn("games/icons", 3, "50x50", "Png"), {
		kind: "pending",
		type: "GameIcon",
		targetId: 3,
		size: "50x50",
		format: "Png",
	})
	assert.equal(pendingStandIn("Screenshot", 3, "50x50", "Png"), null)
	assert.equal(pendingStandIn("GameIcon", 3, "big", "Png"), null)
	assert.equal(pendingStandIn("GameIcon", 3, "50x50", "Png:x"), null)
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
			{ requestId: "8::Outfit:420x420:webp:regular", targetId: 8, state: "Blocked", imageUrl: "" },
			{
				requestId: "9::Avatar:720x720:webp:regular",
				targetId: 9,
				state: "Completed",
				imageUrl: "https://x",
			},
		],
	}

	standInAnswers(
		json,
		(id) => (id === "a" ? { kind: "Avatar", size: "720x720", format: "Png" } : undefined),
		new Map(),
	)

	const [a, b, c, d, e] = json.data
	assert.deepEqual(readStandIn(a?.imageUrl ?? ""), { kind: "avatar", framing: "body", userId: 5 })
	assert.deepEqual(readStandIn(b?.imageUrl ?? ""), { kind: "avatar", framing: "head", userId: 6 })
	assert.equal(c?.state, "Blocked")
	assert.deepEqual(readStandIn(d?.imageUrl ?? ""), { kind: "outfit", outfitId: 8 })
	assert.equal(e?.imageUrl, "https://x")
	assert.equal(a?.state, "Completed")
})

test("a picture still pending after Roblox's first tries is handed over", () => {
	const pendings = new Map<string, number>()
	const answer = () => ({
		data: [
			{ requestId: "3::GameIcon:150x150:webp:regular", targetId: 3, state: "Pending", imageUrl: "" },
		],
	})

	for (let i = 1; i < PENDING_HANDOFF; i++) {
		const json = answer()
		standInAnswers(json, () => undefined, pendings)
		assert.equal(json.data[0]?.state, "Pending")
	}

	const json = answer()
	standInAnswers(json, () => undefined, pendings)
	assert.equal(json.data[0]?.state, "Completed")
	assert.deepEqual(readStandIn(json.data[0]?.imageUrl ?? ""), {
		kind: "pending",
		type: "GameIcon",
		targetId: 3,
		size: "150x150",
		format: "webp",
	})
})

test("answers that aren't thumbnails are left alone", () => {
	for (const json of [null, {}, { data: "x" }, { data: [null, { targetId: "1", state: "Blocked" }] }]) {
		standInAnswers(json, () => undefined, new Map())
	}
})
