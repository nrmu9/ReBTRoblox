import { test } from "node:test"
import assert from "node:assert/strict"
import { decalMesh, NormalId, type PartDecal } from "@/engine/Avatar/Decals"
import { Primitive, primitiveMesh } from "@/engine/Avatar/Primitives"

const decal = (face: NormalId, tiling: PartDecal["tiling"] = null): PartDecal => ({
	face,
	texId: "rbxassetid://1",
	color: [1, 1, 1],
	opacity: 1,
	zIndex: 1,
	tiling,
})

/** Each vertex as "x,y,z" mapped to its "u,v". */
const uvsByCorner = (face: NormalId, size: [number, number, number], tiling: PartDecal["tiling"] = null) => {
	const mesh = decalMesh(primitiveMesh(Primitive.Block), size, decal(face, tiling))
	const corners = new Map<string, string>()

	for (let i = 0; i < mesh.vertices.length / 3; i++) {
		const at = Array.from(mesh.vertices.subarray(i * 3, i * 3 + 3), (x) => x * 2)
		const uv = Array.from(mesh.uvs.subarray(i * 2, i * 2 + 2), (x) => +x.toFixed(3))
		corners.set(at.join(","), uv.join(","))
	}

	return corners
}

test("a decal covers only its face of a block, laid out as Roblox's renders lay it", () => {
	// Corners in half sizes, against the uvs Roblox's own 3D renders give them.
	const expected: [NormalId, Record<string, string>][] = [
		[NormalId.Top, { "-1,1,1": "1,1", "1,1,1": "0,1", "-1,1,-1": "1,0", "1,1,-1": "0,0" }],
		[NormalId.Bottom, { "1,-1,1": "1,1", "-1,-1,1": "0,1", "1,-1,-1": "1,0", "-1,-1,-1": "0,0" }],
		[NormalId.Front, { "-1,1,-1": "1,1", "1,1,-1": "0,1", "-1,-1,-1": "1,0", "1,-1,-1": "0,0" }],
		[NormalId.Back, { "1,1,1": "1,1", "-1,1,1": "0,1", "1,-1,1": "1,0", "-1,-1,1": "0,0" }],
		[NormalId.Right, { "1,1,-1": "1,1", "1,1,1": "0,1", "1,-1,-1": "1,0", "1,-1,1": "0,0" }],
		[NormalId.Left, { "-1,1,1": "1,1", "-1,1,-1": "0,1", "-1,-1,1": "1,0", "-1,-1,-1": "0,0" }],
	]

	for (const [face, corners] of expected) {
		assert.deepEqual(Object.fromEntries(uvsByCorner(face, [4, 1.2, 2])), corners, NormalId[face])
	}
})

test("a texture tiles from the face's top left corner in studs of the part", () => {
	// A 6 by 3 stud front face, two studs a tile across and three down.
	const corners = uvsByCorner(NormalId.Front, [6, 3, 1], { studs: [2, 3], offset: [0, 0] })
	assert.equal(corners.get("1,1,-1"), "0,1")
	assert.equal(corners.get("-1,1,-1"), "3,1")
	assert.equal(corners.get("1,-1,-1"), "0,0")

	const shifted = uvsByCorner(NormalId.Front, [6, 3, 1], { studs: [2, 3], offset: [1, 1.5] })
	assert.equal(shifted.get("1,1,-1"), "-0.5,1.5")
})

test("a decal on a wedge lies on its slope", () => {
	const mesh = decalMesh(primitiveMesh(Primitive.Wedge), [1, 1, 1], decal(NormalId.Front))
	assert.ok(mesh.faces.length > 0)

	for (let i = 0; i < mesh.normals.length; i += 3) {
		assert.ok((mesh.normals[i + 1] ?? 0) > 0 && (mesh.normals[i + 2] ?? 0) < 0)
	}
})
