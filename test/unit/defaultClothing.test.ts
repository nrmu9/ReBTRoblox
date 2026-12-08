import { test } from "node:test"
import assert from "node:assert/strict"
import {
	defaultClothingOf,
	deltaE2000,
	hexToLab,
	neededDefaultClothing,
} from "@/engine/Avatar/defaultClothing"

test("CIEDE2000 matches Sharma, Wu and Dalal's reference pairs", () => {
	const pairs: [[number, number, number], [number, number, number], number][] = [
		[[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
		[[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
		[[50, 0, 0], [50, -1, 2], 2.3669],
		[[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
		[[50, 2.5, 0], [73, 25, -18], 27.1492],
		[[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
		[[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
		[[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
	]

	for (const [a, b, expected] of pairs) {
		assert.equal(+deltaE2000(a, b).toFixed(4), expected)
		assert.equal(+deltaE2000(b, a).toFixed(4), expected)
	}
})

test("hex colours convert to Lab under D65", () => {
	assert.deepEqual(
		hexToLab("#FFFFFF").map((x) => Math.round(x) + 0),
		[100, 0, 0],
	)
	assert.deepEqual(hexToLab("#000000"), [0, 0, 0])
})

const colors = (torso: string, leftLeg: string, rightLeg = leftLeg) => ({ torso, leftLeg, rightLeg })

test("default clothing goes on as Roblox's renders put it on", () => {
	const both = { shirt: true, pants: true }
	const none = { shirt: false, pants: false }

	assert.deepEqual(neededDefaultClothing(colors("#A3A2A5", "#A3A2A5"), 11.4, false, false), both)
	// Legs 11.3 from the torso get it, 11.5 don't.
	assert.deepEqual(neededDefaultClothing(colors("#A3A2A5", "#7E8787"), 11.4, false, false), both)
	assert.deepEqual(neededDefaultClothing(colors("#A3A2A5", "#7B8D96"), 11.4, false, false), none)
	// One leg like the torso is enough.
	assert.deepEqual(neededDefaultClothing(colors("#A3A2A5", "#0D69AC", "#A3A2A5"), 11.4, false, false), both)
	// 8.8 apart in CIEDE2000 though 16.4 in CIE76.
	assert.deepEqual(neededDefaultClothing(colors("#CC8E69", "#A8846F"), 11.4, false, false), both)
	// A shirt leaves only the pants. Pants leave nothing, not even a shirt.
	assert.deepEqual(neededDefaultClothing(colors("#A3A2A5", "#A3A2A5"), 11.4, true, false), {
		shirt: false,
		pants: true,
	})
	assert.deepEqual(neededDefaultClothing(colors("#A3A2A5", "#A3A2A5"), 11.4, false, true), none)
})

test("the default shirt and pants are picked by user id", () => {
	const rules = {
		shirts: [1, 2, 3, 4, 5, 6, 7, 8],
		pants: [11, 12, 13, 14, 15, 16, 17, 18],
		minDifference: 11.4,
	}

	assert.deepEqual(defaultClothingOf(rules, 10964548930), { shirt: 3, pants: 13, minDifference: 11.4 })
	assert.deepEqual(defaultClothingOf(rules, 4577232592), { shirt: 1, pants: 11, minDifference: 11.4 })
	assert.equal(defaultClothingOf(rules, -1), null)
	assert.equal(defaultClothingOf({ ...rules, shirts: [] }, 1), null)
})
