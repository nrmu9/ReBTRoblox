import { test } from "node:test"
import assert from "node:assert/strict"
import { RBXMeshParser } from "@/engine/Parser/MeshParser"

const CORE_SIZE = 4 + 3 * 40 + 4 + 12

/** One triangle in an uncompressed chunked mesh. */
const chunkedMesh = (header: string) => {
	const start = new TextEncoder().encode(`${header}COREMESH`)
	const file = new Uint8Array(start.length + 8 + CORE_SIZE)
	file.set(start)

	const view = new DataView(file.buffer, start.length)
	view.setUint32(0, 1, true)
	view.setUint32(4, CORE_SIZE, true)
	view.setUint32(8, 3, true)
	view.setUint32(132, 1, true)

	for (let i = 0; i < 3; i++) {
		view.setFloat32(12 + i * 40, i + 1, true)
		view.setUint32(136 + i * 4, i, true)
	}

	return file
}

test("a mesh loads with spaces or a carriage return after its version", () => {
	for (const ending of ["\n", "\r\n", " \n", "  \r\n"]) {
		const mesh = RBXMeshParser.parse(chunkedMesh(`version 6.00${ending}`))

		assert.deepEqual([mesh.vertices[0], mesh.vertices[3], mesh.vertices[6]], [1, 2, 3])
		assert.deepEqual(Array.from(mesh.faces), [0, 1, 2])
	}
})

test("a text mesh with a space after its version keeps its half scale", () => {
	const corners = "[2,4,6][0,1,0][0,0,0]".repeat(3)
	const mesh = RBXMeshParser.parse(new TextEncoder().encode(`version 1.00 \n1\n${corners}`))

	assert.equal(mesh.vertices[0], 1)
})

test("anything else after the version is refused", () => {
	assert.throws(() => RBXMeshParser.parse(chunkedMesh("version 6.00x\n")))
})
