import { test } from "node:test"
import assert from "node:assert/strict"
import { sampleSurface, transferSkin, type SkinSource } from "@/engine/Avatar/skinTransfer"
import { matchVerticesByUv } from "@/engine/Avatar/layeredMatch"

/** A flat square from x0 to x1 at y 0..1, z 0, every vertex on one bone. */
const square = (x0: number, x1: number, bone: number): SkinSource => ({
	positions: [x0, 0, 0, x1, 0, 0, x1, 1, 0, x0, 1, 0],
	faces: [0, 1, 2, 0, 2, 3],
	skinIndices: [bone, 0, 0, 0, bone, 0, 0, 0, bone, 0, 0, 0, bone, 0, 0, 0],
	skinWeights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
})

/** Two parts meeting at x 0: bone 0 left, bone 1 right. */
const twoParts = () => sampleSurface([square(-1, 0, 0), square(0, 1, 1)], 2)

const weightOf = (skin: ReturnType<typeof transferSkin>, vertex: number, bone: number) => {
	let sum = 0
	for (let slot = vertex * 4; slot < vertex * 4 + 4; slot++) {
		if (skin.skinIndices[slot] === bone) {
			sum += skin.skinWeights[slot] ?? 0
		}
	}
	return sum
}

test("the surface fills a triangle and blends its corners' bones", () => {
	const surface = sampleSurface(
		[
			{
				positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
				faces: [0, 1, 2],
				skinIndices: [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
				skinWeights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
			},
		],
		2,
		0.25,
	)

	// Each leg takes 4 steps: 15 points.
	assert.equal(surface.positions.length / 3, 15)

	for (let i = 0; i < surface.positions.length / 3; i++) {
		const x = surface.positions[i * 3] ?? 0
		const y = surface.positions[i * 3 + 1] ?? 0
		let one = 0
		let total = 0
		for (let slot = i * 4; slot < i * 4 + 4; slot++) {
			total += surface.weights[slot] ?? 0
			if (surface.bones[slot] === 1) {
				one += surface.weights[slot] ?? 0
			}
		}
		assert.ok(Math.abs(total - 1) < 1e-5)
		assert.ok(Math.abs(one - (x + y)) < 1e-5, `${x},${y} has ${one} of bone 1`)
	}
})

test("a vertex well inside a part takes only that part's bone", () => {
	const skin = transferSkin([-0.6, 0.5, 0.1, 0.6, 0.5, 0.1], twoParts(), 2)

	assert.equal(weightOf(skin, 0, 0), 1)
	assert.equal(weightOf(skin, 1, 1), 1)
})

test("at the joint the two parts' bones share the vertex", () => {
	const skin = transferSkin([0, 0.5, 0.1], twoParts(), 2)

	assert.ok(Math.abs(weightOf(skin, 0, 0) - 0.5) < 0.05)
	assert.ok(Math.abs(weightOf(skin, 0, 1) - 0.5) < 0.05)
})

test("weights change smoothly across the joint, so nothing tears", () => {
	const positions: number[] = []
	for (let i = 0; i <= 100; i++) {
		positions.push(-0.5 + i / 100, 0.5, 0.15)
	}

	const skin = transferSkin(positions, twoParts(), 2)
	let previous = weightOf(skin, 0, 1)

	assert.equal(previous, 0)
	for (let i = 1; i <= 100; i++) {
		const weight = weightOf(skin, i, 1)
		assert.ok(weight >= previous - 1e-6, "never goes back")
		assert.ok(weight - previous < 0.1, `jumps ${weight - previous} at ${i}`)
		previous = weight
	}
	assert.equal(previous, 1)
})

test("a vertex far from the body still takes the nearest part", () => {
	const skin = transferSkin([3, 0.5, 2], twoParts(), 2)

	assert.equal(weightOf(skin, 0, 1), 1)
})

test("every vertex's weights add up to 1", () => {
	const positions: number[] = []
	for (let i = 0; i < 200; i++) {
		positions.push(Math.sin(i) * 2, Math.cos(i * 1.3), Math.sin(i * 0.7) * 0.5)
	}

	const skin = transferSkin(positions, twoParts(), 2)
	for (let i = 0; i < 200; i++) {
		assert.ok(Math.abs(weightOf(skin, i, 0) + weightOf(skin, i, 1) - 1) < 1e-5)
	}
})

test("an empty body leaves the vertices unweighted", () => {
	const skin = transferSkin([0, 0, 0], sampleSurface([], 0), 0)

	assert.deepEqual(Array.from(skin.skinWeights), [0, 0, 0, 0])
})

test("split render vertices go back to the mesh vertex they copy", () => {
	const meshUvs = [0.1, 0.1, 0.5, 0.1, 0.5, 0.5]
	const meshPositions = [0, 0, 0, 1, 0, 0, 1, 1, 0]
	// The render repeats vertex 1 and reorders the rest, rounding uvs to 6 decimals.
	const groupUvs = [0.5, 0.5, 0.500001, 0.1, 0.1, 0.1, 0.5, 0.099999]
	const groupPositions = [1, 1.1, 0, 1, 0.1, 0, 0, 0.1, 0, 1, 0.1, 0]

	assert.deepEqual(matchVerticesByUv(meshUvs, meshPositions, groupUvs, groupPositions), [2, 1, 0, 1])
})

test("vertices sharing a uv, as mirrored halves do, match by position", () => {
	const meshUvs = [0.2, 0.3, 0.2, 0.3]
	const meshPositions = [-1, 0, 0, 1, 0, 0]
	const groupUvs = [0.2, 0.3, 0.2, 0.3]
	const groupPositions = [0.9, 0.1, 0, -1.1, 0, 0]

	assert.deepEqual(matchVerticesByUv(meshUvs, meshPositions, groupUvs, groupPositions), [1, 0])
})

test("a closer uv wins over a closer position", () => {
	const meshUvs = [0.2, 0.3, 0.2035, 0.3]
	const meshPositions = [5, 0, 0, 0, 0, 0]

	assert.deepEqual(matchVerticesByUv(meshUvs, meshPositions, [0.2, 0.3], [0, 0, 0]), [0])
})

test("a render vertex whose uv the mesh lacks fails the match", () => {
	assert.equal(matchVerticesByUv([0.1, 0.1], [0, 0, 0], [0.9, 0.9], [0, 0, 0]), null)
})
