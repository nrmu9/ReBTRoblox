import * as THREE from "three"
import { AssetCache } from "@/engine/AssetCache"
import { RBXAnimator, type AnimationClip } from "@/engine/Avatar/Animator"
import type { FacsData } from "@/engine/Parser/FacsParser"
import type { Mesh } from "@/engine/Parser/MeshParser"
import type { RBXInstance } from "@/engine/Parser/ModelParser"

/** FaceControls properties by the abbreviations a mesh's FACS data names them with. */
export const FACE_CONTROLS = {
	c_COR: "Corrugator",
	c_CR: "ChinRaiser",
	c_CRUL: "ChinRaiserUpperLip",
	c_ELD: "EyesLookDown",
	c_ELL: "EyesLookLeft",
	c_ELR: "EyesLookRight",
	c_ELU: "EyesLookUp",
	c_FN: "Funneler",
	c_FP: "FlatPucker",
	c_JD: "JawDrop",
	c_JL: "JawLeft",
	c_JR: "JawRight",
	c_LLS: "LowerLipSuck",
	c_LP: "LipPresser",
	c_LPT: "LipsTogether",
	c_ML: "MouthLeft",
	c_MR: "MouthRight",
	c_PK: "Pucker",
	c_TD: "TongueDown",
	c_TO: "TongueOut",
	c_TU: "TongueUp",
	c_ULS: "UpperLipSuck",
	l_BL: "LeftBrowLowerer",
	l_CHP: "LeftCheekPuff",
	l_CHR: "LeftCheekRaiser",
	l_DM: "LeftDimpler",
	l_EC: "LeftEyeClosed",
	l_EULR: "LeftEyeUpperLidRaiser",
	l_IBR: "LeftInnerBrowRaiser",
	l_LCD: "LeftLipCornerDown",
	l_LCP: "LeftLipCornerPuller",
	l_LLD: "LeftLowerLipDepressor",
	l_LS: "LeftLipStretcher",
	l_NW: "LeftNoseWrinkler",
	l_OBR: "LeftOuterBrowRaiser",
	l_ULR: "LeftUpperLipRaiser",
	r_BL: "RightBrowLowerer",
	r_CHP: "RightCheekPuff",
	r_CHR: "RightCheekRaiser",
	r_DM: "RightDimpler",
	r_EC: "RightEyeClosed",
	r_EULR: "RightEyeUpperLidRaiser",
	r_IBR: "RightInnerBrowRaiser",
	r_LCD: "RightLipCornerDown",
	r_LCP: "RightLipCornerPuller",
	r_LLD: "RightLowerLipDepressor",
	r_LS: "RightLipStretcher",
	r_NW: "RightNoseWrinkler",
	r_OBR: "RightOuterBrowRaiser",
	r_ULR: "RightUpperLipRaiser",
} as const

export type FaceControlName = (typeof FACE_CONTROLS)[keyof typeof FACE_CONTROLS]

/** A FaceControls property's value, 0 to 1. */
export type FaceControlReader = (name: FaceControlName) => number

/** The skeleton's bones, as the avatar keeps them. Only matrixWorld times inverse is skinned. */
export interface FaceSkinBone {
	name?: string | undefined
	matrixWorld: THREE.Matrix4
	inverse: THREE.Matrix4
}

/** A bone of a skeleton the avatar poses itself. three's skeleton reads only its matrixWorld. */
export class PosedBone extends THREE.Bone implements FaceSkinBone {
	readonly inverse = new THREE.Matrix4()
}

const isControlAbbreviation = (name: string): name is keyof typeof FACE_CONTROLS =>
	Object.hasOwn(FACE_CONTROLS, name)

interface FaceBone {
	name: string | undefined
	/** Into the mesh's bones and this rig's. */
	parent: number
	row: number
	/** It or a parent has a FACS row. */
	movable: boolean
	bind: THREE.Matrix4
	bindInverse: THREE.Matrix4
	/** Mesh space, from the bind pose to the posed one. */
	delta: THREE.Matrix4
	moved: boolean
}

const DEG = Math.PI / 180
const tempMatrix = new THREE.Matrix4()
const tempEuler = new THREE.Euler()

/** Poses a head's face bones from FaceControls values. Precomputed per mesh, so a frame only sums columns. */
export class FaceRig {
	declare controls: (FaceControlName | null)[]
	declare correctives: number[][]
	/** Per column, each row's px, py, pz, rx, ry, rz. */
	declare columns: Float32Array[]
	declare weights: Float32Array
	declare sums: Float32Array
	declare bones: FaceBone[]
	declare moved: number[]
	declare posed: boolean

	constructor(facs: FacsData, mesh: Mesh) {
		const meshBones = mesh.bones ?? []
		const rows = facs.boneNames.length

		this.controls = facs.controlNames.map((x) => (isControlAbbreviation(x) ? FACE_CONTROLS[x] : null))
		this.correctives = facs.correctives
		this.weights = new Float32Array(facs.cols).fill(NaN)
		this.sums = new Float32Array(rows * 6)
		this.moved = []
		this.posed = false

		this.columns = []
		for (let col = 0; col < facs.cols; col++) {
			const column = new Float32Array(rows * 6)

			for (let row = 0; row < rows; row++) {
				const at = row * facs.cols + col
				column[row * 6] = facs.transforms.px[at] ?? 0
				column[row * 6 + 1] = facs.transforms.py[at] ?? 0
				column[row * 6 + 2] = facs.transforms.pz[at] ?? 0
				column[row * 6 + 3] = (facs.transforms.rx[at] ?? 0) * DEG
				column[row * 6 + 4] = (facs.transforms.ry[at] ?? 0) * DEG
				column[row * 6 + 5] = (facs.transforms.rz[at] ?? 0) * DEG
			}

			this.columns.push(column)
		}

		const indexOf = new Map(meshBones.map((bone, index) => [bone, index]))

		this.bones = meshBones.map((bone) => {
			const [
				x = 0,
				y = 0,
				z = 0,
				r00 = 1,
				r01 = 0,
				r02 = 0,
				r10 = 0,
				r11 = 1,
				r12 = 0,
				r20 = 0,
				r21 = 0,
				r22 = 1,
			] = bone.cframe ?? []
			const bind = new THREE.Matrix4().set(
				r00,
				r01,
				r02,
				x,
				r10,
				r11,
				r12,
				y,
				r20,
				r21,
				r22,
				z,
				0,
				0,
				0,
				1,
			)

			return {
				name: bone.name,
				parent: bone.parent ? (indexOf.get(bone.parent) ?? -1) : -1,
				row: bone.name === undefined ? -1 : facs.boneNames.indexOf(bone.name),
				movable: false,
				bind,
				bindInverse: bind.clone().invert(),
				delta: new THREE.Matrix4(),
				moved: false,
			}
		})

		// Parents come first, as solve relies on too.
		for (const bone of this.bones) {
			bone.movable = bone.row !== -1 || !!this.bones[bone.parent]?.movable
		}
	}

	/** True when the weights changed since the last call. */
	updateWeights(read: FaceControlReader) {
		const weights = this.weights
		let changed = false

		for (let col = 0; col < this.controls.length; col++) {
			const name = this.controls[col]
			const weight = name ? Math.max(0, Math.min(1, read(name))) : 0

			if (weights[col] !== weight) {
				weights[col] = weight
				changed = true
			}
		}

		if (changed) {
			for (let i = 0; i < this.correctives.length; i++) {
				let weight = 1

				for (const control of this.correctives[i] ?? []) {
					weight *= weights[control] ?? 0
				}

				weights[this.controls.length + i] = weight
			}
		}

		return changed
	}

	solve() {
		const sums = this.sums.fill(0)
		let any = false

		for (let col = 0; col < this.columns.length; col++) {
			const weight = this.weights[col] ?? 0
			const column = this.columns[col]

			if (weight === 0 || !column) {
				continue
			}

			any = true
			for (let i = 0; i < sums.length; i++) {
				sums[i] = (sums[i] ?? 0) + weight * (column[i] ?? 0)
			}
		}

		this.moved.length = 0
		this.posed = any

		for (const [index, bone] of this.bones.entries()) {
			const parent = this.bones[bone.parent]
			const at = bone.row * 6
			const posed =
				any &&
				bone.row !== -1 &&
				(sums[at] !== 0 ||
					sums[at + 1] !== 0 ||
					sums[at + 2] !== 0 ||
					sums[at + 3] !== 0 ||
					sums[at + 4] !== 0 ||
					sums[at + 5] !== 0)

			bone.moved = posed || !!parent?.moved

			if (posed) {
				// A bone's Transform: its rotation, then its offset, both in its own bind frame.
				tempMatrix
					.makeRotationFromEuler(
						tempEuler.set(sums[at + 3] ?? 0, sums[at + 4] ?? 0, sums[at + 5] ?? 0, "XYZ"),
					)
					.setPosition(sums[at] ?? 0, sums[at + 1] ?? 0, sums[at + 2] ?? 0)

				bone.delta.multiplyMatrices(bone.bind, tempMatrix).multiply(bone.bindInverse)

				if (parent?.moved) {
					bone.delta.premultiply(parent.delta)
				}
			} else if (bone.moved && parent) {
				bone.delta.copy(parent.delta)
			}

			if (bone.moved) {
				this.moved.push(index)
			}
		}
	}

	/** After the avatar sets its bones. Leaves them untouched when every control is 0. */
	pose(read: FaceControlReader, skin: FaceSkinBone[], isJoint: (name: string) => boolean) {
		if (this.updateWeights(read)) {
			this.solve()
		}

		for (const index of this.moved) {
			const bone = skin[index]
			const faceBone = this.bones[index]

			if (bone && faceBone && !isJoint(bone.name ?? "")) {
				bone.matrixWorld.copy(faceBone.delta)
				bone.inverse.identity()
			}
		}
	}
}

const rigs = new WeakMap<FacsData, FaceRig>()

export const faceRigOf = (mesh: Mesh | undefined) => {
	const facs = mesh?.facs
	if (!facs || !mesh.bones) {
		return null
	}

	let rig = rigs.get(facs)
	if (!rig) {
		rig = new FaceRig(facs, mesh)
		rigs.set(facs, rig)
	}

	return rig
}

/** How far, in head mesh units, past its nearest head vertex a vertex still follows the head. */
const SURFACE_REACH = 0.04
/** A vertex farther than this from every head vertex stays put. */
const SURFACE_RANGE = 0.3
const SURFACE_CELL = 0.08
/** Added to a vertex's distance from the head when weighing it, so the ones touching it don't take over alone. */
const SURFACE_ROOT = 0.02

/** The head's rest shape and skin, in its mesh space. */
export interface HeadSurface {
	positions: ArrayLike<number>
	skinIndices: ArrayLike<number>
	skinWeights: ArrayLike<number>
	/** Per head bone, whether the face can move it. */
	movable: ArrayLike<boolean>
}

/** Per bound vertex, up to 4 head bones and their weights. -1 pads. */
export interface SurfaceBinding {
	vertices: Uint32Array
	bones: Int32Array
	weights: Float32Array
	/** Per vertex given, how far its nearest head vertex is. NaN when none is in range. */
	distances: Float32Array
}

/** Head vertices bucketed by cell, so a lookup only visits the cells around a point. */
class SurfaceGrid {
	declare positions: ArrayLike<number>
	declare cell: number
	declare min: number[]
	declare size: number[]
	declare starts: Int32Array
	declare items: Int32Array

	constructor(positions: ArrayLike<number>) {
		const count = Math.floor(positions.length / 3)
		const min = [Infinity, Infinity, Infinity]
		const max = [-Infinity, -Infinity, -Infinity]

		for (let i = 0; i < count * 3; i++) {
			const axis = i % 3
			min[axis] = Math.min(min[axis] ?? 0, positions[i] ?? 0)
			max[axis] = Math.max(max[axis] ?? 0, positions[i] ?? 0)
		}

		this.positions = positions
		this.min = min.map((value) => (Number.isFinite(value) ? value : 0))
		// A huge mesh gets bigger cells rather than millions of them.
		const extent = Math.max(
			...max.map((value, axis) => (Number.isFinite(value) ? value - (this.min[axis] ?? 0) : 0)),
		)
		this.cell = Math.max(SURFACE_CELL, extent / 64)
		this.size = max.map((value, axis) =>
			Number.isFinite(value) ? Math.floor((value - (this.min[axis] ?? 0)) / this.cell) + 1 : 1,
		)

		const cells = new Int32Array(count)
		const starts = new Int32Array(this.cellCount + 1)

		for (let i = 0; i < count; i++) {
			const cell = this.cellAt(
				positions[i * 3] ?? 0,
				positions[i * 3 + 1] ?? 0,
				positions[i * 3 + 2] ?? 0,
			)
			cells[i] = cell
			starts[cell + 1] = (starts[cell + 1] ?? 0) + 1
		}

		for (let cell = 0; cell < this.cellCount; cell++) {
			starts[cell + 1] = (starts[cell + 1] ?? 0) + (starts[cell] ?? 0)
		}

		const filled = starts.slice(0, -1)
		const items = new Int32Array(count)

		for (let i = 0; i < count; i++) {
			const cell = cells[i] ?? 0
			items[filled[cell] ?? 0] = i
			filled[cell] = (filled[cell] ?? 0) + 1
		}

		this.starts = starts
		this.items = items
	}

	get cellCount() {
		return (this.size[0] ?? 1) * (this.size[1] ?? 1) * (this.size[2] ?? 1)
	}

	coord(value: number, axis: number) {
		return Math.floor((value - (this.min[axis] ?? 0)) / this.cell)
	}

	cellAt(x: number, y: number, z: number) {
		const [sx = 1, sy = 1, sz = 1] = this.size
		const cx = Math.min(sx - 1, Math.max(0, this.coord(x, 0)))
		const cy = Math.min(sy - 1, Math.max(0, this.coord(y, 1)))
		const cz = Math.min(sz - 1, Math.max(0, this.coord(z, 2)))
		return (cx * sy + cy) * sz + cz
	}

	/** Calls back with each head vertex and its squared distance. Covers cells up to `ring` around the point, or only that ring. */
	visit(
		x: number,
		y: number,
		z: number,
		ring: number,
		shellOnly: boolean,
		callback: (index: number, distance: number) => void,
	) {
		const [sx = 1, sy = 1, sz = 1] = this.size
		const cx = this.coord(x, 0)
		const cy = this.coord(y, 1)
		const cz = this.coord(z, 2)
		const positions = this.positions

		for (let ix = Math.max(0, cx - ring); ix <= Math.min(sx - 1, cx + ring); ix++) {
			for (let iy = Math.max(0, cy - ring); iy <= Math.min(sy - 1, cy + ring); iy++) {
				for (let iz = Math.max(0, cz - ring); iz <= Math.min(sz - 1, cz + ring); iz++) {
					if (
						shellOnly &&
						Math.max(Math.abs(ix - cx), Math.abs(iy - cy), Math.abs(iz - cz)) !== ring
					) {
						continue
					}

					const cell = (ix * sy + iy) * sz + iz
					for (let at = this.starts[cell] ?? 0; at < (this.starts[cell + 1] ?? 0); at++) {
						const index = this.items[at] ?? 0
						const dx = (positions[index * 3] ?? 0) - x
						const dy = (positions[index * 3 + 1] ?? 0) - y
						const dz = (positions[index * 3 + 2] ?? 0) - z
						callback(index, dx * dx + dy * dy + dz * dz)
					}
				}
			}
		}
	}
}

/**
 * Ties each vertex with a share to the face bones of the head vertices near it, as the head's cage would carry it.
 * A head vertex weighs less the farther it is past the nearest one, so neighbouring vertices never tear apart.
 */
export const bindToSurface = (
	positions: ArrayLike<number>,
	share: ArrayLike<number>,
	toHead: THREE.Matrix4,
	head: HeadSurface,
): SurfaceBinding => {
	const vertices: number[] = []

	for (let i = 0; i < share.length; i++) {
		if ((share[i] ?? 0) > 1e-3) {
			vertices.push(i)
		}
	}

	const grid = new SurfaceGrid(head.positions)
	const bones = new Int32Array(vertices.length * 4).fill(-1)
	const weights = new Float32Array(vertices.length * 4)
	const sums = new Float32Array(head.movable.length)
	const touched: number[] = []
	const bound: number[] = []
	const distances = new Float32Array(share.length).fill(NaN)
	const point = new THREE.Vector3()
	const rings = Math.ceil(SURFACE_RANGE / grid.cell)

	let nearest = Infinity
	let closest = 0
	let total = 0

	const findNearest = (_index: number, distance: number) => {
		nearest = Math.min(nearest, distance)
	}

	const gather = (index: number, distance: number) => {
		const t = (Math.sqrt(distance) - closest) / SURFACE_REACH
		if (t >= 1) {
			return
		}

		const falloff = (1 - t * t) ** 2
		total += falloff

		for (let k = index * 4; k < index * 4 + 4; k++) {
			const weight = head.skinWeights[k] ?? 0
			const bone = head.skinIndices[k] ?? 0

			if (weight > 0 && head.movable[bone]) {
				if (!touched.includes(bone)) {
					touched.push(bone)
				}
				sums[bone] = (sums[bone] ?? 0) + falloff * weight
			}
		}
	}

	for (const vertex of vertices) {
		const j = bound.length
		point
			.set(positions[vertex * 3] ?? 0, positions[vertex * 3 + 1] ?? 0, positions[vertex * 3 + 2] ?? 0)
			.applyMatrix4(toHead)

		nearest = Infinity
		for (let ring = 0; ring <= rings; ring++) {
			grid.visit(point.x, point.y, point.z, ring, true, findNearest)

			// Anything in a farther ring is at least this far away.
			if (nearest <= (ring * grid.cell) ** 2) {
				break
			}
		}

		if (nearest > SURFACE_RANGE ** 2) {
			continue
		}

		closest = Math.sqrt(nearest)
		distances[vertex] = closest
		total = 0
		grid.visit(
			point.x,
			point.y,
			point.z,
			Math.floor((closest + SURFACE_REACH) / grid.cell) + 1,
			false,
			gather,
		)

		let moving = 0
		for (const bone of touched) {
			moving += sums[bone] ?? 0
		}

		// The strongest 4 keep the whole moving share between them.
		let kept = 0
		for (let slot = 0; slot < 4; slot++) {
			let best = -1

			for (const bone of touched) {
				if ((sums[bone] ?? 0) > (best === -1 ? 0 : (sums[best] ?? 0))) {
					best = bone
				}
			}

			if (best === -1) {
				break
			}

			bones[j * 4 + slot] = best
			weights[j * 4 + slot] = sums[best] ?? 0
			kept += sums[best] ?? 0
			sums[best] = 0
		}

		const scale = kept > 0 ? ((share[vertex] ?? 0) * moving) / (kept * total) : 0
		for (let slot = j * 4; slot < j * 4 + 4; slot++) {
			weights[slot] = (weights[slot] ?? 0) * scale
		}

		for (const bone of touched) {
			sums[bone] = 0
		}
		touched.length = 0

		if (scale > 0) {
			bound.push(vertex)
		} else {
			bones.fill(-1, j * 4, j * 4 + 4)
		}
	}

	return {
		vertices: Uint32Array.from(bound),
		bones: bones.slice(0, bound.length * 4),
		weights: weights.slice(0, bound.length * 4),
		distances,
	}
}

/** A posable object as the avatar keeps it. */
export interface FaceFollowTarget {
	matrix: THREE.Matrix4
	geometry: THREE.BufferGeometry
}

/** Recomputed from the moving rig each frame, so exact equality would rebind on rounding alone. */
const isNear = (a: THREE.Matrix4, b: THREE.Matrix4) =>
	a.elements.every((value, i) => Math.abs(value - (b.elements[i] ?? 0)) < 1e-4)

/** An accessory bone the head lacks, moved by a blend of the head bones under its vertices. */
interface SurfaceBlend {
	bone: number
	heads: Int32Array
	weights: Float32Array
}

/**
 * Moves a layered accessory worn on a head with the head's face.
 * Bones the head also has take the head's pose, as with skinned eyebrows and eyelashes. When following the surface,
 * each bone the head lacks takes the pose of the head under its vertices, so its part of the mesh moves as one.
 */
export class FaceFollower {
	declare head: Mesh
	declare mesh: Mesh
	declare rig: FaceRig
	/** Per accessory bone, the head bone that poses it, or -1. */
	declare routes: Int32Array
	/** Per accessory bone, whether the head has no bone by its name. */
	declare unknown: boolean[]
	declare surface: boolean
	/** Whether any of it can move with the face at all. */
	declare follows: boolean
	/** Per head bone, its pose in the accessory's space, set for the moved ones each frame. */
	declare matrices: THREE.Matrix4[]
	declare toHead: THREE.Matrix4
	declare fromHead: THREE.Matrix4

	declare blends: SurfaceBlend[]
	/** What the blends were made from: the accessory's and the head's position attributes, and toHead. */
	declare source: THREE.BufferAttribute | null
	declare headSource: THREE.BufferAttribute | null
	declare boundTo: THREE.Matrix4

	constructor(head: Mesh, mesh: Mesh, rig: FaceRig, surface: boolean) {
		this.head = head
		this.mesh = mesh
		this.rig = rig
		this.surface = surface

		const indexOf = new Map(rig.bones.map((bone, index) => [bone.name, index]))
		const bones = mesh.bones ?? []

		this.routes = Int32Array.from(bones, (bone) => {
			const index = indexOf.get(bone.name) ?? -1
			return rig.bones[index]?.movable ? index : -1
		})
		this.unknown = bones.map((bone) => !indexOf.has(bone.name))
		this.follows = (surface && this.unknown.includes(true)) || this.routes.some((route) => route !== -1)

		this.matrices = rig.bones.map(() => new THREE.Matrix4())
		this.toHead = new THREE.Matrix4()
		this.fromHead = new THREE.Matrix4()

		this.blends = []
		this.source = null
		this.headSource = null
		this.boundTo = new THREE.Matrix4()
	}

	/** After the avatar sets the accessory's bones this frame. Leaves them untouched while the face rests. */
	pose(
		skin: FaceSkinBone[],
		head: FaceFollowTarget,
		accessory: FaceFollowTarget,
		isJoint: (name: string) => boolean,
	) {
		const rig = this.rig

		if (!this.follows || rig.moved.length === 0) {
			return
		}

		const toHead = this.toHead.copy(head.matrix).invert().multiply(accessory.matrix)
		const fromHead = this.fromHead.copy(toHead).invert()

		for (const index of rig.moved) {
			const delta = rig.bones[index]?.delta
			if (delta) {
				this.matrices[index]?.multiplyMatrices(fromHead, delta).multiply(toHead)
			}
		}

		for (let i = 0; i < this.routes.length; i++) {
			const bone = skin[i]
			const route = this.routes[i] ?? -1
			const matrix = this.matrices[route]

			if (bone && matrix && rig.bones[route]?.moved && !isJoint(bone.name ?? "")) {
				bone.matrixWorld.copy(matrix)
				bone.inverse.identity()
			}
		}

		if (this.surface) {
			this.follow(skin, head, accessory, isJoint)
		}
	}

	follow(
		skin: FaceSkinBone[],
		head: FaceFollowTarget,
		accessory: FaceFollowTarget,
		isJoint: (name: string) => boolean,
	) {
		const source = accessory.geometry.getAttribute("position")
		const headSource = head.geometry.getAttribute("position")

		if (!(source instanceof THREE.BufferAttribute) || !(headSource instanceof THREE.BufferAttribute)) {
			return
		}

		if (source !== this.source || headSource !== this.headSource || !isNear(this.boundTo, this.toHead)) {
			this.bind(accessory.geometry, source, headSource, isJoint)
		}

		const rig = this.rig

		for (const blend of this.blends) {
			const bone = skin[blend.bone]
			if (!bone) {
				continue
			}

			let moved = false
			const out = bone.matrixWorld.elements

			for (let i = 0; i < blend.heads.length; i++) {
				const index = blend.heads[i] ?? -1
				const matrix = this.matrices[index]

				if (!matrix || !rig.bones[index]?.moved) {
					continue
				}

				if (!moved) {
					moved = true
					bone.matrixWorld.identity()
					bone.inverse.identity()
				}

				// A linear blend of the head bones' poses, around the identity of a still head.
				const weight = blend.weights[i] ?? 0
				const m = matrix.elements
				for (let k = 0; k < 16; k++) {
					out[k] = (out[k] ?? 0) + weight * ((m[k] ?? 0) - (k % 5 === 0 ? 1 : 0))
				}
			}
		}
	}

	bind(
		geometry: THREE.BufferGeometry,
		source: THREE.BufferAttribute,
		headSource: THREE.BufferAttribute,
		isJoint: (name: string) => boolean,
	) {
		this.source = source
		this.headSource = headSource
		this.boundTo.copy(this.toHead)
		this.blends = []

		const vertexCount = source.count
		const skinIndices = geometry.getAttribute("skinIndex")?.array
		const skinWeights = geometry.getAttribute("skinWeight")?.array
		const headSkin = this.head
		const bones = this.mesh.bones ?? []

		if (
			!skinIndices ||
			!skinWeights ||
			skinIndices.length !== vertexCount * 4 ||
			!headSkin.skinIndices ||
			!headSkin.skinWeights
		) {
			return
		}

		const followed = this.unknown.map((unknown, bone) => unknown && !isJoint(bones[bone]?.name ?? ""))
		if (!followed.includes(true)) {
			return
		}

		const share = new Float32Array(vertexCount)

		for (let i = 0; i < skinIndices.length; i++) {
			if (followed[skinIndices[i] ?? 0]) {
				share[i >> 2] = (share[i >> 2] ?? 0) + (skinWeights[i] ?? 0)
			}
		}

		const binding = bindToSurface(source.array, share, this.toHead, {
			positions: headSource.array,
			skinIndices: headSkin.skinIndices,
			skinWeights: headSkin.skinWeights,
			movable: this.rig.bones.map((bone) => bone.movable),
		})

		// Each bone takes the head's motion under its vertices, the ones on the skin counting most, as lash roots do.
		const headCount = this.rig.bones.length
		const totals = new Float32Array(bones.length)
		const sums = new Float32Array(bones.length * headCount)
		const weighOf = (vertex: number, weight: number) =>
			weight / ((binding.distances[vertex] ?? NaN) + SURFACE_ROOT)

		for (let i = 0; i < skinIndices.length; i++) {
			const bone = skinIndices[i] ?? 0
			const weight = weighOf(i >> 2, skinWeights[i] ?? 0)

			if (followed[bone] && weight > 0) {
				totals[bone] = (totals[bone] ?? 0) + weight
			}
		}

		for (let j = 0; j < binding.vertices.length; j++) {
			const vertex = binding.vertices[j] ?? 0
			const vertexShare = share[vertex] ?? 0

			for (let own = vertex * 4; own < vertex * 4 + 4; own++) {
				const bone = skinIndices[own] ?? 0
				const weight = weighOf(vertex, skinWeights[own] ?? 0)

				if (!followed[bone] || !(weight > 0) || vertexShare <= 0) {
					continue
				}

				for (let slot = j * 4; slot < j * 4 + 4; slot++) {
					const index = binding.bones[slot] ?? -1
					if (index !== -1) {
						const at = bone * headCount + index
						sums[at] = (sums[at] ?? 0) + (weight * (binding.weights[slot] ?? 0)) / vertexShare
					}
				}
			}
		}

		for (let bone = 0; bone < bones.length; bone++) {
			const total = totals[bone] ?? 0
			const heads: number[] = []
			const weights: number[] = []

			if (!(total > 0)) {
				continue
			}

			for (let index = 0; index < headCount; index++) {
				const weight = (sums[bone * headCount + index] ?? 0) / total
				if (weight > 1e-3) {
					heads.push(index)
					weights.push(weight)
				}
			}

			if (heads.length) {
				this.blends.push({ bone, heads: Int32Array.from(heads), weights: Float32Array.from(weights) })
			}
		}
	}
}

/** A piece's roots are its vertices nearly as close to the head as its nearest one. The margin is this share of its range of distances, or this much if larger. */
const ROOT_SHARE = 0.1
const ROOT_REACH = 0.004
/** A patch of roots this steep off the lid's line is a strand resting on the skin. The slope is seen from the root that moves most as the eyes close. */
const ROOT_SLOPE = Math.tan(30 * DEG)

const unionFind = (count: number) => {
	const parent = Int32Array.from({ length: count }, (_, i) => i)

	const find = (vertex: number) => {
		let root = vertex
		while ((parent[root] ?? root) !== root) {
			root = parent[root] ?? root
		}
		while ((parent[vertex] ?? vertex) !== root) {
			const next = parent[vertex] ?? vertex
			parent[vertex] = root
			vertex = next
		}
		return root
	}
	const join = (a: number, b: number) => {
		parent[find(a)] = find(b)
	}

	return { find, join }
}

/**
 * Per vertex, the vertex whose skin it takes. The roots of a connected piece are its vertices nearest the head, and
 * they take their own. The rest take the nearest root's, so a lash strand moves with its root rather than stretching
 * to the skin under its tip. Given each vertex's motion as the eyes close, a strand lying up the lid toward the brow
 * keeps only the roots at its lid end.
 */
export const rootsOf = (
	positions: ArrayLike<number>,
	faces: ArrayLike<number>,
	distances: ArrayLike<number>,
	lift?: ArrayLike<number>,
) => {
	const count = Math.floor(positions.length / 3)
	const { find, join } = unionFind(count)
	const edges: number[] = []

	for (let i = 0; i + 2 < faces.length; i += 3) {
		const a = faces[i] ?? 0
		const b = faces[i + 1] ?? 0
		const c = faces[i + 2] ?? 0
		edges.push(a, b, b, c, a, c)
	}

	// Vertices split for uvs or normals sit at the same place and belong together.
	const at = new Map<string, number>()
	for (let i = 0; i < count; i++) {
		const key = `${positions[i * 3]},${positions[i * 3 + 1]},${positions[i * 3 + 2]}`
		const other = at.get(key)
		if (other === undefined) {
			at.set(key, i)
		} else {
			edges.push(i, other)
		}
	}

	for (let i = 0; i + 1 < edges.length; i += 2) {
		join(edges[i] ?? 0, edges[i + 1] ?? 0)
	}

	const closest = new Map<number, number>()
	const farthest = new Map<number, number>()
	for (let i = 0; i < count; i++) {
		const distance = distances[i] ?? NaN
		const piece = find(i)
		if (distance < (closest.get(piece) ?? Infinity)) {
			closest.set(piece, distance)
		}
		if (distance > (farthest.get(piece) ?? -Infinity)) {
			farthest.set(piece, distance)
		}
	}

	const isRoot = new Uint8Array(count)
	for (let i = 0; i < count; i++) {
		const piece = find(i)
		const near = closest.get(piece) ?? -Infinity
		const reach = Math.max(ROOT_REACH, ROOT_SHARE * ((farthest.get(piece) ?? near) - near))
		if ((distances[i] ?? NaN) <= near + reach) {
			isRoot[i] = 1
		}
	}

	if (lift) {
		// Touching roots form one patch where the piece meets the skin.
		const patches = unionFind(count)
		for (let i = 0; i + 1 < edges.length; i += 2) {
			const a = edges[i] ?? 0
			const b = edges[i + 1] ?? 0
			if (isRoot[a] && isRoot[b]) {
				patches.join(a, b)
			}
		}

		const liftOf = (i: number) => Math.hypot(lift[i * 3] ?? 0, lift[i * 3 + 1] ?? 0, lift[i * 3 + 2] ?? 0)
		const lids = new Map<number, number>()
		const centres = new Map<number, THREE.Vector3>()
		const sizes = new Map<number, number>()

		for (let i = 0; i < count; i++) {
			if (isRoot[i]) {
				const piece = find(i)
				const lid = lids.get(piece)
				if (lid === undefined || liftOf(i) > liftOf(lid)) {
					lids.set(piece, i)
				}

				const patch = patches.find(i)
				const centre = centres.get(patch) ?? new THREE.Vector3()
				centre.x += positions[i * 3] ?? 0
				centre.y += positions[i * 3 + 1] ?? 0
				centre.z += positions[i * 3 + 2] ?? 0
				centres.set(patch, centre)
				sizes.set(patch, (sizes.get(patch) ?? 0) + 1)
			}
		}

		const offset = new THREE.Vector3()
		const direction = new THREE.Vector3()

		for (let i = 0; i < count; i++) {
			const lid = lids.get(find(i)) ?? i
			const patch = patches.find(i)
			const centre = centres.get(patch)

			if (!isRoot[i] || !centre || patch === patches.find(lid) || !(liftOf(lid) > 0)) {
				continue
			}

			offset
				.copy(centre)
				.divideScalar(sizes.get(patch) ?? 1)
				.sub(direction.fromArray(positions, lid * 3))
			direction.fromArray(lift, lid * 3).normalize()

			const across = Math.abs(offset.dot(direction))
			const along = Math.sqrt(Math.max(0, offset.lengthSq() - across * across))

			if (across > ROOT_SLOPE * along) {
				isRoot[i] = 0
			}
		}
	}

	const roots = new Map<number, number[]>()
	for (let i = 0; i < count; i++) {
		if (isRoot[i]) {
			const piece = find(i)
			const list = roots.get(piece) ?? []
			list.push(i)
			roots.set(piece, list)
		}
	}

	const result = Int32Array.from({ length: count }, (_, i) => i)
	for (let i = 0; i < count; i++) {
		const list = roots.get(find(i))
		if (!list || isRoot[i]) {
			continue
		}

		let best = Infinity
		for (const root of list) {
			const dx = (positions[root * 3] ?? 0) - (positions[i * 3] ?? 0)
			const dy = (positions[root * 3 + 1] ?? 0) - (positions[i * 3 + 1] ?? 0)
			const dz = (positions[root * 3 + 2] ?? 0) - (positions[i * 3 + 2] ?? 0)
			const distance = dx * dx + dy * dy + dz * dz
			if (distance < best) {
				best = distance
				result[i] = root
			}
		}
	}

	return result
}

/**
 * An AutoSkin brow or lash, skinned from the head as Roblox does: each vertex takes the face bones of the head under it.
 * Its skin points at proxy bones, the first staying put and each other posing like one head bone.
 */
export class FaceAutoSkin {
	declare head: Mesh
	declare rig: FaceRig
	/** Lash strands move with their roots. Brows lie on the skin and follow it everywhere. */
	declare strands: boolean
	/** Per proxy bone, the head bone it poses like. -1 for the one that stays put. */
	declare proxies: number[]
	declare bones: PosedBone[]
	declare toHead: THREE.Matrix4
	declare fromHead: THREE.Matrix4
	/** What the skin was made from: the accessory's and the head's position attributes, and toHead. */
	declare source: THREE.BufferAttribute | null
	declare headSource: THREE.BufferAttribute | null
	declare boundTo: THREE.Matrix4

	constructor(head: Mesh, rig: FaceRig, strands: boolean) {
		this.head = head
		this.rig = rig
		this.strands = strands
		this.proxies = []
		this.bones = []
		this.toHead = new THREE.Matrix4()
		this.fromHead = new THREE.Matrix4()
		this.source = null
		this.headSource = null
		this.boundTo = new THREE.Matrix4()
	}

	/** Poses the proxy bones after the head's this frame. False while the face rests, when the mesh can stay rigid. */
	pose(head: FaceFollowTarget, accessory: FaceFollowTarget) {
		const rig = this.rig

		if (rig.moved.length === 0) {
			return false
		}

		const source = accessory.geometry.getAttribute("position")
		const headSource = head.geometry.getAttribute("position")

		if (!(source instanceof THREE.BufferAttribute) || !(headSource instanceof THREE.BufferAttribute)) {
			return false
		}

		const toHead = this.toHead.copy(head.matrix).invert().multiply(accessory.matrix)
		const fromHead = this.fromHead.copy(toHead).invert()

		if (source !== this.source || headSource !== this.headSource || !isNear(this.boundTo, toHead)) {
			this.bind(accessory.geometry, source, headSource)
		}

		let moved = false

		for (const [proxy, index] of this.proxies.entries()) {
			const bone = this.bones[proxy]
			const faceBone = rig.bones[index]

			if (!bone) {
				continue
			}

			if (faceBone?.moved) {
				bone.matrixWorld.multiplyMatrices(fromHead, faceBone.delta).multiply(toHead)
				moved = true
			} else {
				bone.matrixWorld.identity()
			}
		}

		return moved
	}

	bind(geometry: THREE.BufferGeometry, source: THREE.BufferAttribute, headSource: THREE.BufferAttribute) {
		this.source = source
		this.headSource = headSource
		this.boundTo.copy(this.toHead)
		this.proxies = [-1]

		const count = source.count
		const skinIndices = new Uint16Array(count * 4)
		const skinWeights = new Float32Array(count * 4)
		const head = this.head

		for (let vertex = 0; vertex < count; vertex++) {
			skinWeights[vertex * 4] = 1
		}

		if (head.skinIndices && head.skinWeights) {
			const binding = bindToSurface(source.array, new Float32Array(count).fill(1), this.toHead, {
				positions: headSource.array,
				skinIndices: head.skinIndices,
				skinWeights: head.skinWeights,
				movable: this.rig.bones.map((bone) => bone.movable),
			})
			const proxyOf = new Map<number, number>()

			for (let j = 0; j < binding.vertices.length; j++) {
				const at = (binding.vertices[j] ?? 0) * 4
				let moving = 0
				let kept = 0

				for (let slot = 0; slot < 4; slot++) {
					moving += binding.weights[j * 4 + slot] ?? 0
				}

				// Slot 0 keeps the still part, so the strongest 3 take the whole moving share.
				for (let slot = 0; slot < 3; slot++) {
					kept += binding.bones[j * 4 + slot] === -1 ? 0 : (binding.weights[j * 4 + slot] ?? 0)
				}

				for (let slot = 0; slot < 3; slot++) {
					const index = binding.bones[j * 4 + slot] ?? -1
					if (index === -1 || !(kept > 0)) {
						continue
					}

					let proxy = proxyOf.get(index)
					if (proxy === undefined) {
						proxy = this.proxies.length
						proxyOf.set(index, proxy)
						this.proxies.push(index)
					}

					skinIndices[at + slot + 1] = proxy
					skinWeights[at + slot + 1] = ((binding.weights[j * 4 + slot] ?? 0) * moving) / kept
				}

				skinWeights[at] = 1 - Math.min(1, moving)
			}

			const faces = geometry.getIndex()?.array ?? Uint32Array.from({ length: count }, (_, i) => i)
			const roots = this.strands
				? rootsOf(source.array, faces, binding.distances, this.lidLift(source.array, binding))
				: []

			for (let vertex = 0; vertex < roots.length; vertex++) {
				const root = roots[vertex] ?? vertex
				if (root !== vertex) {
					skinIndices.copyWithin(vertex * 4, root * 4, root * 4 + 4)
					skinWeights.copyWithin(vertex * 4, root * 4, root * 4 + 4)
				}
			}
		}

		this.bones = this.proxies.map(() => new PosedBone())
		geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4))
		geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4))
	}

	/** Per vertex, in the accessory's space, how its skin carries it as both eyes close. */
	lidLift(positions: ArrayLike<number>, binding: SurfaceBinding) {
		const lift = new Float32Array(positions.length)
		const facs = this.head.facs

		if (!facs) {
			return lift
		}

		// Its own rig, as the shared one holds this frame's pose.
		const rig = new FaceRig(facs, this.head)
		rig.updateWeights((name) => (name === "LeftEyeClosed" || name === "RightEyeClosed" ? 1 : 0))
		rig.solve()

		const point = new THREE.Vector3()
		const moved = new THREE.Vector3()
		const target = new THREE.Vector3()

		for (let j = 0; j < binding.vertices.length; j++) {
			const vertex = binding.vertices[j] ?? 0
			point.fromArray(positions, vertex * 3).applyMatrix4(this.toHead)
			target.copy(point)

			for (let slot = j * 4; slot < j * 4 + 4; slot++) {
				const bone = rig.bones[binding.bones[slot] ?? -1]
				if (bone?.moved) {
					moved.copy(point).applyMatrix4(bone.delta).sub(point)
					target.addScaledVector(moved, binding.weights[slot] ?? 0)
				}
			}

			target
				.applyMatrix4(this.fromHead)
				.sub(point.applyMatrix4(this.fromHead))
				.toArray(lift, vertex * 3)
		}

		return lift
	}
}

export type MoodSource = "outfit" | "preview"

/** The Animation a MoodAnimation asset plays: R15Anim > mood > Animation. */
const moodAnimationIdOf = (model: readonly RBXInstance[]) => {
	const find = (list: readonly RBXInstance[], inMood: boolean): string | null => {
		for (const inst of list) {
			if (inMood && inst.ClassName === "Animation" && typeof inst["AnimationId"] === "string") {
				return AssetCache.getAssetIdFromUrl(inst["AnimationId"])
			}

			const found = find(
				inst.Children,
				inMood || (inst.ClassName === "StringValue" && inst.Name === "mood"),
			)
			if (found) {
				return found
			}
		}

		return null
	}

	return find(model, false)
}

/** The avatar's face: its mood, idle under whatever the playing animations set. */
export class AvatarFace {
	declare moods: Partial<Record<MoodSource, number | null>>
	declare moodId: number | null
	declare mood: AnimationClip | null
	declare moodStart: number
	declare animator: InstanceType<typeof RBXAnimator> | null
	declare time: number

	constructor() {
		this.moods = {}
		this.moodId = null
		this.mood = null
		this.moodStart = 0
		this.animator = null
		this.time = 0
	}

	/** A previewed mood wins over the outfit's. Null clears that source. */
	setMood(source: MoodSource, assetId: number | null) {
		this.moods[source] = assetId

		const moodId = this.moods.preview ?? this.moods.outfit ?? null
		if (moodId === this.moodId) {
			return
		}

		this.moodId = moodId
		this.mood = null

		if (!moodId) {
			return
		}

		void AssetCache.loadModel(moodId)
			.then((model) => {
				const animId = model && moodAnimationIdOf(model)
				return animId ? AssetCache.loadAnimation(animId) : null
			})
			.then((clip) => {
				if (this.moodId === moodId && clip) {
					this.mood = clip
					this.moodStart = performance.now()
				}
			})
			.catch(() => {})
	}

	update(animator: InstanceType<typeof RBXAnimator>) {
		this.animator = animator
		this.time = (performance.now() - this.moodStart) / 1e3
	}

	read: FaceControlReader = (name) => {
		const animator = this.animator
		const covered = animator?.faceWeights.get(name) ?? 0
		const value = animator?.faceValues.get(name) ?? 0

		const mood = this.mood
		const keyframes = covered < 1 ? mood?.faceControls?.[name] : undefined

		if (!mood || !keyframes) {
			return value
		}

		const time = mood.length > 0 ? this.time % mood.length : 0
		return value + (1 - covered) * (RBXAnimator.sampleFace(keyframes, time, !!mood.isCurveAnimation) ?? 0)
	}
}
