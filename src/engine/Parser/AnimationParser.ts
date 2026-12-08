import { assert, must, stringToBuffer } from "@/util"
import { ByteReader } from "@/engine/Parser/ByteReader"
import type { CFrameTuple, QuatTuple } from "@/engine/types"
import { RBXInstance } from "@/engine/Parser/ModelParser"

// ValuesAndTimes: each array follows an unknown u32 (always 1) and its count.

export interface PoseKeyframe {
	time: number
	pos: [number, number, number]
	rot: QuatTuple
	easingdir: number | undefined
	easingstyle: number | undefined
}

export interface CurveKey {
	time: number
	interpolationMode: number
	flags: number
	value: number
	left_tangent: number
	right_tangent: number
}

// A type, not an interface, so it also reads as a Record of curves by axis.
export type AxisCurves = {
	x: CurveKey[]
	y: CurveKey[]
	z: CurveKey[]
}

export interface CurveKeyframes {
	position?: AxisCurves
	rotation?: AxisCurves
	rotationOrder?: string | undefined
}

/** A FaceControls NumberPose. */
export interface FaceKeyframe {
	time: number
	value: number
	easingdir: number | undefined
	easingstyle: number | undefined
}

interface ClipBase {
	priority: number
	loop: boolean
	length: number
}

/** A KeyframeSequence: poses by "Parent.Part", sorted by time. */
export interface PoseClip extends ClipBase {
	isCurveAnimation?: false
	authoredHipHeight: number | null
	keyframes: Record<string, PoseKeyframe[]>
	faceControls?: Record<string, FaceKeyframe[]>
}

/** A CurveAnimation: position and rotation curves by "Parent.Part". */
export interface CurveClip extends ClipBase {
	isCurveAnimation: true
	keyframes: Record<string, CurveKeyframes>
	faceControls?: Record<string, CurveKey[]>
}

export type AnimationClip = PoseClip | CurveClip

const ROTATION_ORDERS = ["XYZ", "XZY", "YZX", "YXZ", "ZXY", "ZYX"]

const numberOf = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined)

export const RBXAnimationParser = {
	CFrameToQuat(cf: CFrameTuple): QuatTuple {
		const trace = cf[3] + cf[7] + cf[11]
		let qw: number, qx: number, qy: number, qz: number

		if (trace > 0) {
			const S = Math.sqrt(1 + trace) * 2
			qw = S / 4
			qx = (cf[10] - cf[8]) / S
			qy = (cf[5] - cf[9]) / S
			qz = (cf[6] - cf[4]) / S
		} else if (cf[3] > cf[7] && cf[3] > cf[11]) {
			const S = Math.sqrt(1.0 + cf[3] - cf[7] - cf[11]) * 2
			qw = (cf[10] - cf[8]) / S
			qx = S / 4
			qy = (cf[4] + cf[6]) / S
			qz = (cf[5] + cf[9]) / S
		} else if (cf[7] > cf[11]) {
			const S = Math.sqrt(1.0 + cf[7] - cf[3] - cf[11]) * 2
			qw = (cf[5] - cf[9]) / S
			qx = (cf[4] + cf[6]) / S
			qy = S / 4
			qz = (cf[8] + cf[10]) / S
		} else {
			const S = Math.sqrt(1.0 + cf[11] - cf[3] - cf[7]) * 2
			qw = (cf[6] - cf[4]) / S
			qx = (cf[5] + cf[9]) / S
			qy = (cf[8] + cf[10]) / S
			qz = S / 4
		}

		return [qx, qy, qz, qw]
	},

	/** A KeyframeSequence or CurveAnimation, or a model whose first instance is one. */
	parse(input: unknown): AnimationClip {
		const sequence = Array.isArray(input) ? input[0] : input
		assert(sequence instanceof RBXInstance, "sequence is not an Instance")

		const priority = numberOf(sequence["Priority"]) ?? 1000 // 1000 is Core, the lowest priority
		const base: ClipBase = {
			priority: (priority === 1000 ? -1 : priority) + 1,
			loop: !!sequence["Loop"],
			length: 0,
		}

		if (sequence.ClassName === "KeyframeSequence") {
			const result: PoseClip = {
				...base,
				keyframes: {},
				authoredHipHeight: numberOf(sequence["AuthoredHipHeight"]) ?? null,
			}

			for (const keyframe of sequence.Children) {
				if (keyframe.ClassName !== "Keyframe") {
					continue
				}

				const time = numberOf(keyframe["Time"]) ?? 0

				if (time > result.length) {
					result.length = time
				}

				for (const rootPose of keyframe.Children) {
					if (rootPose.ClassName === "Pose") {
						this.parsePoses(result, rootPose, time)
					}
				}
			}

			for (const keyframes of Object.values(result.keyframes)) {
				keyframes.sort((a, b) => a.time - b.time)
			}

			for (const keyframes of Object.values(result.faceControls ?? {})) {
				keyframes.sort((a, b) => a.time - b.time)
			}

			return result
		}

		if (sequence.ClassName === "CurveAnimation") {
			const result: CurveClip = { ...base, keyframes: {}, isCurveAnimation: true }

			for (const child of sequence.Children) {
				this.parseCurves(result, child)
			}

			return result
		}

		throw new TypeError(`Invalid instance of class '${sequence.ClassName}' passed to parseAnimation`)
	},

	/** A FloatCurve's keys, which also stretch the clip to its last one. */
	readCurveKeys(result: ClipBase, valuesAndTimes: unknown): CurveKey[] {
		const reader = new ByteReader(stringToBuffer(String(valuesAndTimes)))
		const curves: CurveKey[] = []

		reader.Jump(4)
		const valueCount = reader.UInt32LE()

		for (let i = 0; i < valueCount; i++) {
			curves[i] = {
				time: -1,
				interpolationMode: reader.UInt8(),
				flags: reader.UInt8(),
				value: reader.FloatLE(),
				left_tangent: reader.FloatLE(),
				right_tangent: reader.FloatLE(),
			}
		}

		reader.Jump(4)
		const timeCount = reader.UInt32LE()

		assert(timeCount === valueCount, "value and time count do not match")

		for (let i = 0; i < timeCount; i++) {
			const time = (must(curves[i], "curve key").time = reader.UInt32LE() / 2400)

			if (time > result.length) {
				result.length = time
			}
		}

		return curves
	},

	parseCurves(result: CurveClip, target: RBXInstance) {
		for (const child of target.Children) {
			if (child.ClassName === "Folder") {
				this.parseCurves(result, child)
			} else if (target.Name === "FaceControls" && child.ClassName === "FloatCurve") {
				if (child["ValuesAndTimes"]) {
					;(result.faceControls ??= {})[child.Name] = this.readCurveKeys(
						result,
						child["ValuesAndTimes"],
					)
				}
			} else if (
				(child.ClassName === "Vector3Curve" && child.Name === "Position") ||
				(child.ClassName === "EulerRotationCurve" && child.Name === "Rotation")
			) {
				const curveType = child.Name === "Position" ? "position" : "rotation"

				const keyframeName = `${target.Parent?.Name}.${target.Name}`
				const keyframes = (result.keyframes[keyframeName] ??= {})
				const axes: AxisCurves = { x: [], y: [], z: [] }

				if (curveType === "position") {
					keyframes.position = axes
				} else {
					keyframes.rotationOrder = ROTATION_ORDERS[numberOf(child["RotationOrder"]) ?? 0]
					keyframes.rotation = axes
				}

				for (const component of child.Children) {
					const valuesAndTimes = component["ValuesAndTimes"]

					if (component.ClassName !== "FloatCurve" || !valuesAndTimes) {
						continue
					}

					const axis = component.Name.toLowerCase()

					if (axis === "x" || axis === "y" || axis === "z") {
						axes[axis] = this.readCurveKeys(result, valuesAndTimes)
					}
				}
			}
		}
	},

	parsePoses(result: PoseClip, rootPose: RBXInstance, time: number) {
		for (const pose of rootPose.Children) {
			if (pose.ClassName === "Folder" && pose.Name === "FaceControls") {
				this.parseFacePoses(result, pose, time)
				continue
			}

			if (pose.ClassName !== "Pose") {
				continue
			}

			if ((numberOf(pose["Weight"]) ?? 0) > 0) {
				const name = `${rootPose.Name}.${pose.Name}`
				const cf: CFrameTuple = must(pose.CFrame, "Pose CFrame")

				;(result.keyframes[name] ??= []).push({
					time,
					pos: [cf[0], cf[1], cf[2]],
					rot: this.CFrameToQuat(cf),
					easingdir: numberOf(pose["EasingDirection"]),
					easingstyle: numberOf(pose["EasingStyle"]),
				})
			}

			this.parsePoses(result, pose, time)
		}
	},

	parseFacePoses(result: PoseClip, folder: RBXInstance, time: number) {
		for (const pose of folder.Children) {
			const value = numberOf(pose["Value"])

			if (
				pose.ClassName !== "NumberPose" ||
				value === undefined ||
				!((numberOf(pose["Weight"]) ?? 0) > 0)
			) {
				continue
			}

			;((result.faceControls ??= {})[pose.Name] ??= []).push({
				time,
				value,
				easingdir: numberOf(pose["EasingDirection"]),
				easingstyle: numberOf(pose["EasingStyle"]),
			})
		}
	},
}
