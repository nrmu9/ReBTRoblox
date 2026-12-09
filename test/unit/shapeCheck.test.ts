import { test } from "node:test"
import assert from "node:assert/strict"
import { logCaught, shapeChanged, ShapeError } from "@/pageWorld/shape"
import { pinnedFriendsFunctions } from "@/pageWorld/pinnedFriends"
import { thumbnailsFunctions } from "@/pageWorld/thumbnails"
import { getUnknown } from "@/util/unknown"

// The hooks wrap the page's fetch once, so every test shares it. Each report goes out once per page load.

const reports: unknown[] = []
const answers = new Map<string, { body: unknown; status: number }>()

Object.assign(globalThis, {
	window: globalThis,
	document: new EventTarget(),
	XMLHttpRequest: class {
		open() {}
		send() {}
	},
})

document.addEventListener("btroblox/content/shapeChanged", (ev) => {
	reports.push(getUnknown(ev, "detail"))
})

globalThis.fetch = (async (input: RequestInfo | URL) => {
	const answer = answers.get(String(input))
	return new Response(JSON.stringify(answer?.body), { status: answer?.status ?? 200 })
}) as typeof fetch

const pageFetch = async (url: string, body: unknown, status = 200) => {
	answers.set(url, { body, status })
	reports.length = 0
	return (await fetch(url)).json()
}

pinnedFriendsFunctions.pinFriends(1, [3])
thumbnailsFunctions.missingPictures()

const FRIENDS = "https://friends.roblox.com/v1/users/1/friends"
const FIND = "https://friends.roblox.com/v1/users/1/friends/find?limit=50"
const HEADSHOTS = "https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=2&size=48x48&format=Png"

test("a report goes out once per feature and field", () => {
	reports.length = 0
	shapeChanged("someFeature", "some field")
	shapeChanged("someFeature", "some field")
	shapeChanged("someFeature", "other field")

	assert.deepEqual(reports, [
		["someFeature", "some field"],
		["someFeature", "other field"],
	])
})

test("a hook's catch reports a ShapeError as a shape change and other errors to the console", () => {
	reports.length = 0
	const logged: unknown[] = []
	const error = console.error
	console.error = (...args: unknown[]) => logged.push(args)

	try {
		logCaught(new ShapeError("caughtFeature", "a field"), "caughtFeature")
		logCaught(new TypeError("a bug"), "caughtFeature", "[btr] label")
	} finally {
		console.error = error
	}

	assert.deepEqual(reports, [["caughtFeature", "a field"]])
	assert.equal(logged.length, 1)
})

test("friends in the shape Roblox sends are pinned without a report", async () => {
	const json = await pageFetch(FRIENDS, { data: [{ id: 2 }, { id: 3 }] })
	assert.deepEqual(json, { data: [{ id: 3 }, { id: 2 }] })

	const page = await pageFetch(FIND, { PageItems: [{ id: 2 }, { id: 3 }], NextCursor: null })
	assert.deepEqual(page, { PageItems: [{ id: 3 }, { id: 2 }], NextCursor: null })
	assert.deepEqual(reports, [])
})

test("an error answer is passed on without a report", async () => {
	const json = await pageFetch(FRIENDS, { errors: [{ code: 0 }] }, 500)
	assert.deepEqual(json, { errors: [{ code: 0 }] })
	assert.deepEqual(reports, [])
})

test("friends in a changed shape reach the page untouched, with a report", async () => {
	const changed = { friends: [{ id: 2 }, { id: 3 }] }
	const json = await pageFetch(FRIENDS, changed)

	assert.deepEqual(json, changed)
	assert.deepEqual(reports, [["pinFriends", "friend list"]])
})

test("pictures in the shape Roblox sends pass without a report", async () => {
	const body = { data: [{ targetId: 2, state: "Completed", imageUrl: "https://t.test/2.png" }] }
	const json = await pageFetch(HEADSHOTS, body)

	assert.deepEqual(json, body)
	assert.deepEqual(reports, [])
})

test("pictures in a changed shape reach the page untouched, with a report", async () => {
	const changed = { thumbnails: [{ targetId: 2, state: "Blocked" }] }
	const json = await pageFetch(HEADSHOTS, changed)

	assert.deepEqual(json, changed)
	assert.deepEqual(reports, [["missingPictures", "thumbnail list"]])
})
