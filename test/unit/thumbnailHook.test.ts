import { test } from "node:test"
import assert from "node:assert/strict"
import { hookedFetch } from "@/pageWorld/hooks"
import { thumbnailsFunctions } from "@/pageWorld/thumbnails"
import { getUnknown } from "@/util/unknown"

Object.assign(globalThis, {
	window: globalThis,
	document: new EventTarget(),
	XMLHttpRequest: class {
		open() {}
		send() {}
	},
})

const shapes: unknown[] = []
document.addEventListener("btroblox/content/shapeChanged", (ev) => shapes.push(getUnknown(ev, "detail")))

thumbnailsFunctions.missingPictures()

const ask = async (path: string, json: unknown) => {
	shapes.length = 0
	const send = async () => new Response(JSON.stringify(json))
	const res = await hookedFetch(send, [`https://thumbnails.roblox.com/v1/${path}`])
	assert.deepEqual(await res.json(), json)
	return shapes.length
}

const single = { targetId: 507766388, state: "Completed", imageUrl: "https://tr.rbxcdn.com/a" }

test("an endpoint that answers with one picture is not a changed list", async () => {
	assert.equal(await ask("asset-thumbnail-animated?assetId=507766388", single), 0)
	assert.equal(await ask("metadata?x=1", { isWebappUseCacheEnabled: false }), 0)
})

test("a list endpoint without its list is", async () => {
	assert.equal(await ask("assets?assetIds=1&size=150x150&format=Png", { data: [single] }), 0)
	assert.equal(await ask("assets?assetIds=1&size=150x150&format=Png", single), 1)
})
