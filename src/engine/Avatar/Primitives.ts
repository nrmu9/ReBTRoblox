import * as THREE from "three"
import type { Mesh } from "@/engine/Parser/MeshParser"
import type { Vector3Tuple } from "@/engine/types"
import { assertNever } from "@/util/never"

/** Roblox's built-in shapes, each a unit-sized mesh scaled up to the part. */
export enum Primitive {
	Block,
	Ball,
	/** Along X, as Part and SpecialMesh cylinders are. */
	Cylinder,
	/** Along Y, as the old CylinderMesh is. */
	UprightCylinder,
	Wedge,
}

// Part.Shape (PartType)
const PartType = { Ball: 0, Block: 1, Cylinder: 2, Wedge: 3 } as const

/** Parts whose Shape picks their shape. A VehicleSeat has no Shape and is a block. */
const ShapedClassNames = new Set(["Part", "Seat", "VehicleSeat"])

// SpecialMesh.MeshType
const MeshType = { Wedge: 2, Sphere: 3, Cylinder: 4, Brick: 6 } as const

const SEGMENTS = 32

const createGeometry = (shape: Primitive): THREE.BufferGeometry => {
	switch (shape) {
		case Primitive.Block:
			return new THREE.BoxGeometry(1, 1, 1)
		case Primitive.Ball:
			return new THREE.SphereGeometry(0.5, SEGMENTS, SEGMENTS / 2)
		case Primitive.Cylinder:
			return new THREE.CylinderGeometry(0.5, 0.5, 1, SEGMENTS).rotateZ(Math.PI / 2)
		case Primitive.UprightCylinder:
			return new THREE.CylinderGeometry(0.5, 0.5, 1, SEGMENTS)
		case Primitive.Wedge: {
			// Full height at the back, sloping down to the front edge.
			const geometry = new THREE.BoxGeometry(1, 1, 1).toNonIndexed()
			const position = geometry.getAttribute("position")

			for (let i = 0; i < position.count; i++) {
				if (position.getY(i) > 0 && position.getZ(i) < 0) {
					position.setY(i, -0.5)
				}
			}

			geometry.computeVertexNormals()
			return geometry
		}
		default:
			return assertNever(shape)
	}
}

const meshes = new Map<Primitive, Mesh>()

/** The shape as a parsed mesh, shared by every part of that shape. */
export const primitiveMesh = (shape: Primitive): Mesh => {
	let mesh = meshes.get(shape)

	if (!mesh) {
		const geometry = createGeometry(shape)
		const position = geometry.getAttribute("position")
		const index = geometry.getIndex()

		mesh = {
			vertices: new Float32Array(position.array),
			normals: new Float32Array(geometry.getAttribute("normal").array),
			uvs: new Float32Array(geometry.getAttribute("uv").array),
			faces: index
				? new Uint32Array(index.array)
				: Uint32Array.from({ length: position.count }, (_, i) => i),
			lods: [],
		}

		geometry.dispose()
		meshes.set(shape, mesh)
	}

	return mesh
}

/** What a part with no mesh of its own looks like: its class and Shape pick it, its Size sizes it. */
export const partPrimitive = (
	className: string,
	partType: number | undefined,
	size: Vector3Tuple,
): { shape: Primitive; scale: Vector3Tuple } | null => {
	const [x, y, z] = size

	if (className === "WedgePart") {
		return { shape: Primitive.Wedge, scale: [x, y, z] }
	}

	if (!ShapedClassNames.has(className)) {
		return null
	}

	switch (partType ?? PartType.Block) {
		case PartType.Block:
			return { shape: Primitive.Block, scale: [x, y, z] }
		case PartType.Ball: {
			const diameter = Math.min(x, y, z)
			return { shape: Primitive.Ball, scale: [diameter, diameter, diameter] }
		}
		case PartType.Cylinder: {
			const diameter = Math.min(y, z)
			return { shape: Primitive.Cylinder, scale: [x, diameter, diameter] }
		}
		case PartType.Wedge:
			return { shape: Primitive.Wedge, scale: [x, y, z] }
		default:
			return null
	}
}

/** A SpecialMesh, BlockMesh or CylinderMesh that shapes its part instead of loading a file. Scale multiplies the part's Size. */
export const meshPrimitive = (
	className: string,
	meshType: number | undefined,
	size: Vector3Tuple,
	meshScale: Vector3Tuple = [1, 1, 1],
): { shape: Primitive; scale: Vector3Tuple } | null => {
	let shape: Primitive

	if (className === "BlockMesh") {
		shape = Primitive.Block
	} else if (className === "CylinderMesh") {
		shape = Primitive.UprightCylinder
	} else {
		switch (meshType) {
			case MeshType.Brick:
				shape = Primitive.Block
				break
			case MeshType.Sphere:
				shape = Primitive.Ball
				break
			case MeshType.Cylinder:
				shape = Primitive.Cylinder
				break
			case MeshType.Wedge:
				shape = Primitive.Wedge
				break
			default:
				return null
		}
	}

	return { shape, scale: [size[0] * meshScale[0], size[1] * meshScale[1], size[2] * meshScale[2]] }
}
