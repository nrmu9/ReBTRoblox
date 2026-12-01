import type { Mesh } from "@/engine/Parser/MeshParser"
import type { Vector3Tuple } from "@/engine/types"

/** Enum.NormalId: the face of a part a Decal or Texture is on. */
export enum NormalId {
	Right,
	Top,
	Back,
	Left,
	Bottom,
	Front,
}

/** A Decal stretched over one face of a part, or a Texture tiled across it. */
export interface PartDecal {
	face: NormalId
	texId: string
	/** Color3, which tints the image. */
	color: Vector3Tuple
	opacity: number
	zIndex: number
	/** A Texture's StudsPerTileU/V and OffsetStudsU/V; a Decal has none. */
	tiling: { studs: readonly [number, number]; offset: readonly [number, number] } | null
}

type Axis = 0 | 1 | 2

/** The axis a face points along, and the axes the image's right and up run along, each with its sign. */
interface FaceAxes {
	normal: readonly [Axis, number]
	right: readonly [Axis, number]
	up: readonly [Axis, number]
}

// As Roblox's own renders lay images on each face.
const FACES: Record<NormalId, FaceAxes> = {
	[NormalId.Right]: { normal: [0, 1], right: [2, -1], up: [1, 1] },
	[NormalId.Top]: { normal: [1, 1], right: [0, -1], up: [2, 1] },
	[NormalId.Back]: { normal: [2, 1], right: [0, 1], up: [1, 1] },
	[NormalId.Left]: { normal: [0, -1], right: [2, 1], up: [1, 1] },
	[NormalId.Bottom]: { normal: [1, -1], right: [0, 1], up: [2, 1] },
	[NormalId.Front]: { normal: [2, -1], right: [0, -1], up: [1, 1] },
}

/**
 * The triangles of a unit-sized shape that face the decal's way, with uvs that lay its image flat over that face:
 * stretched to the face for a Decal, or tiled from its top left corner in studs of the part's size for a Texture.
 */
export const decalMesh = (shape: Mesh, size: Vector3Tuple, decal: PartDecal): Mesh => {
	const { normal, right, up } = FACES[decal.face]
	const { vertices, normals, faces } = shape

	const width = size[right[0]]
	const height = size[up[0]]
	const [tilesU, tilesV] = decal.tiling
		? [width / decal.tiling.studs[0], height / decal.tiling.studs[1]]
		: [1, 1]
	const [shiftU, shiftV] = decal.tiling
		? [decal.tiling.offset[0] / decal.tiling.studs[0], decal.tiling.offset[1] / decal.tiling.studs[1]]
		: [0, 0]

	const kept: number[] = []
	const at = (index: number, axis: Axis) => vertices[index * 3 + axis] ?? 0
	// The other two axes, in the order whose cross product points along the face's axis.
	const [n, m]: readonly [Axis, Axis] = normal[0] === 0 ? [1, 2] : normal[0] === 1 ? [2, 0] : [0, 1]

	for (let i = 0; i + 2 < faces.length; i += 3) {
		const a = faces[i] ?? 0
		const b = faces[i + 1] ?? 0
		const c = faces[i + 2] ?? 0
		// The triangle's normal along the face's axis, which keeps its sign however the shape is stretched.
		const facing =
			(at(b, n) - at(a, n)) * (at(c, m) - at(a, m)) - (at(b, m) - at(a, m)) * (at(c, n) - at(a, n))

		if (facing * normal[1] > 1e-6) {
			kept.push(a, b, c)
		}
	}

	const count = kept.length
	const outVertices = new Float32Array(count * 3)
	const outNormals = new Float32Array(count * 3)
	const outUvs = new Float32Array(count * 2)

	for (let i = 0; i < count; i++) {
		const index = kept[i] ?? 0

		for (let k = 0; k < 3; k++) {
			outVertices[i * 3 + k] = vertices[index * 3 + k] ?? 0
			outNormals[i * 3 + k] = normals[index * 3 + k] ?? 0
		}

		// From the face's left and top edges, 0 to 1 across it.
		const fromLeft = 0.5 + at(index, right[0]) * right[1]
		const fromTop = 0.5 - at(index, up[0]) * up[1]

		outUvs[i * 2] = fromLeft * tilesU - shiftU
		outUvs[i * 2 + 1] = 1 - (fromTop * tilesV - shiftV)
	}

	return {
		vertices: outVertices,
		normals: outNormals,
		uvs: outUvs,
		faces: Uint32Array.from({ length: count }, (_, i) => i),
		lods: [],
	}
}
