import { test } from "node:test"
import assert from "node:assert/strict"
import { meshPrimitive, partPrimitive, Primitive, primitiveMesh } from "@/engine/Avatar/Primitives"

test("a part's Shape picks its shape, sized as Roblox sizes it", () => {
	assert.deepEqual(partPrimitive("Part", 1, [1, 2, 3]), { shape: Primitive.Block, scale: [1, 2, 3] })
	assert.deepEqual(partPrimitive("Part", undefined, [1, 2, 3]), {
		shape: Primitive.Block,
		scale: [1, 2, 3],
	})
	// A ball is as wide as the part's smallest side, a cylinder runs along X.
	assert.deepEqual(partPrimitive("Part", 0, [2, 1, 3]), { shape: Primitive.Ball, scale: [1, 1, 1] })
	assert.deepEqual(partPrimitive("Part", 2, [4, 2, 1]), {
		shape: Primitive.Cylinder,
		scale: [4, 1, 1],
	})
	assert.deepEqual(partPrimitive("WedgePart", undefined, [1, 2, 3]), {
		shape: Primitive.Wedge,
		scale: [1, 2, 3],
	})
	assert.deepEqual(partPrimitive("VehicleSeat", undefined, [1, 2, 3]), {
		shape: Primitive.Block,
		scale: [1, 2, 3],
	})
	assert.equal(partPrimitive("TrussPart", 1, [1, 1, 1]), null)
})

test("a SpecialMesh shape stretches to its part, times its Scale; a mesh file is no shape", () => {
	assert.deepEqual(meshPrimitive("SpecialMesh", 3, [2, 1, 1], [1, 2, 3]), {
		shape: Primitive.Ball,
		scale: [2, 2, 3],
	})
	assert.deepEqual(meshPrimitive("CylinderMesh", undefined, [1, 2, 1]), {
		shape: Primitive.UprightCylinder,
		scale: [1, 2, 1],
	})
	assert.equal(meshPrimitive("SpecialMesh", 5, [1, 1, 1]), null)
	assert.equal(meshPrimitive("SpecialMesh", 0, [1, 1, 1]), null)
})

test("shapes are unit sized, and a wedge slopes down to its front", () => {
	for (const shape of [Primitive.Block, Primitive.Ball, Primitive.Cylinder, Primitive.Wedge]) {
		const { vertices, faces, normals, uvs } = primitiveMesh(shape)
		const max = Math.max(...vertices.map(Math.abs))

		assert.ok(Math.abs(max - 0.5) < 1e-6, `shape ${shape} reaches ${max}`)
		assert.equal(normals.length, vertices.length)
		assert.equal(uvs.length, (vertices.length / 3) * 2)
		assert.ok(faces.length > 0 && faces.length % 3 === 0)
	}

	const wedge = primitiveMesh(Primitive.Wedge).vertices

	for (let i = 0; i < wedge.length; i += 3) {
		if ((wedge[i + 2] ?? 0) < 0) {
			assert.equal(wedge[i + 1], -0.5)
		}
	}
})
