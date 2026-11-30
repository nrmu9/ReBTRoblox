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

/** The skeleton's bones, as the avatar keeps them; only matrixWorld times inverse is skinned. */
export interface FaceSkinBone {
	name?: string | undefined
	matrixWorld: THREE.Matrix4
	inverse: THREE.Matrix4
}

const isControlAbbreviation = (name: string): name is keyof typeof FACE_CONTROLS =>
	Object.hasOwn(FACE_CONTROLS, name)

interface FaceBone {
	/** Into the mesh's bones and this rig's. */
	parent: number
	row: number
	bind: THREE.Matrix4
	bindInverse: THREE.Matrix4
	/** Mesh space, from the bind pose to the posed one. */
	delta: THREE.Matrix4
	moved: boolean
}

const DEG = Math.PI / 180
const tempMatrix = new THREE.Matrix4()
const tempEuler = new THREE.Euler()

/** Poses a head's face bones from FaceControls values; precomputed per mesh, so a frame only sums columns. */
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
				parent: bone.parent ? (indexOf.get(bone.parent) ?? -1) : -1,
				row: bone.name === undefined ? -1 : facs.boneNames.indexOf(bone.name),
				bind,
				bindInverse: bind.clone().invert(),
				delta: new THREE.Matrix4(),
				moved: false,
			}
		})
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

	/** After the avatar sets its bones; leaves them untouched when every control is 0. */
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

	/** A previewed mood wins over the outfit's; null clears that source. */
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
