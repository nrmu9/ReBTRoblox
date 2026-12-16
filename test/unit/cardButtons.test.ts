import { test } from "node:test"
import assert from "node:assert/strict"
import { orderButtons } from "@/features/quickPlay/buttons"

test("card buttons follow the saved order, and ones it lacks keep their place", () => {
	assert.deepEqual(orderButtons([]), ["play", "servers", "bookmark", "hide"])
	assert.deepEqual(orderButtons(["hide", "bookmark", "servers", "play"]), [
		"hide",
		"bookmark",
		"servers",
		"play",
	])
	assert.deepEqual(orderButtons(["bookmark", "gone", "play"]), ["bookmark", "servers", "play", "hide"])
})
