import { test } from "node:test"
import assert from "node:assert/strict"
import { Material, materialPattern, materialSurface, materialUvs } from "@/engine/Avatar/Materials"
import { Primitive, primitiveMesh } from "@/engine/Avatar/Primitives"

/** The uv extent of the block's face facing along `normal`. */
const faceSpan = (uvs: Float32Array, normals: Float32Array, normal: [number, number, number]) => {
	const us: number[] = []
	const vs: number[] = []

	for (let i = 0; i < normals.length / 3; i++) {
		if (normal.every((n, k) => Math.abs((normals[i * 3 + k] ?? 0) - n) < 1e-6)) {
			us.push(uvs[i * 2] ?? 0)
			vs.push(uvs[i * 2 + 1] ?? 0)
		}
	}

	return [Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)].map((x) => +x.toFixed(6))
}

test("a block's faces tile by studs of the part's size, as Roblox's 3D exports lay them", () => {
	// A 4 x 1.2 x 2 Wood part exports 0.8 x 0.4 on top and 0.4 x 0.24 on its X sides.
	const block = primitiveMesh(Primitive.Block)
	const { uvs } = materialUvs(block, [4, 1.2, 2], 5)

	assert.deepEqual(faceSpan(uvs, block.normals, [0, 1, 0]), [0.8, 0.4])
	assert.deepEqual(faceSpan(uvs, block.normals, [1, 0, 0]), [0.4, 0.24])
	assert.deepEqual(faceSpan(uvs, block.normals, [0, 0, 1]), [0.8, 0.24])
	assert.equal(block.uvs.length, uvs.length)
})

test("only materials with a look change a part; Neon and SmoothPlastic stay plain", () => {
	assert.equal(materialSurface(Material.SmoothPlastic), null)
	assert.equal(materialSurface(Material.Neon), null)

	const concrete = materialSurface(Material.Concrete)
	assert.ok(concrete?.map)
	assert.equal(concrete.studs, 5)
	assert.equal(materialSurface(Material.Concrete), concrete)

	const glass = materialSurface(Material.Glass)
	assert.equal(glass?.map, null)
	assert.ok((glass?.roughness ?? 1) < 1)
})

test("tiles stay in range and wrap without a seam", () => {
	for (const material of [Material.Wood, Material.Brick, Material.Cobblestone, Material.Grass]) {
		const pattern = materialPattern(material)
		assert.ok(pattern)

		const size = Math.sqrt(pattern.shade.length)
		let edge = 0
		let inside = 0

		for (let y = 0; y < size; y++) {
			const at = (x: number) => pattern.shade[y * size + x] ?? 0
			assert.ok(at(0) >= 0 && at(0) <= 1)
			edge += Math.abs(at(size - 1) - at(0))
			inside += Math.abs(at(size / 2) - at(size / 2 - 1))
		}

		assert.ok(edge < inside * 3 + size * 0.01, `material ${material} has a seam`)
	}
})
