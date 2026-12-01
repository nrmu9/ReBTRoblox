import type { QuatTuple, Vector3Tuple } from "@/engine/types"
import { must } from "@/util"

/** One pose of a KeyframeSequence. */
export interface PoseKeyframe {
	time: number
	pos: Vector3Tuple
	rot: QuatTuple
	easingdir?: number | undefined
	easingstyle?: number | undefined
}

/** One key of a CurveAnimation's FloatCurve. */
export interface CurveKey {
	time: number
	interpolationMode: number
	flags: number
	value: number
	left_tangent: number
	right_tangent: number
}

/** A joint's curves, per axis. */
export interface CurveKeyframes {
	position?: Record<string, CurveKey[]>
	rotation?: Record<string, CurveKey[]>
	rotationOrder?: string | undefined
}

/** One NumberPose of a FaceControls property. */
export interface FaceKeyframe {
	time: number
	value: number
	easingdir?: number | undefined
	easingstyle?: number | undefined
}

/** What the animation parser gives: pose lists, or curves when isCurveAnimation. */
export interface AnimationClip {
	loop?: boolean
	priority?: number
	length: number
	isCurveAnimation?: boolean
	keyframes: Record<string, PoseKeyframe[] | CurveKeyframes>
	/** FaceControls properties by name: NumberPoses, or FloatCurve keys when isCurveAnimation. */
	faceControls?: Record<string, FaceKeyframe[] | CurveKey[]>
}

/** A joint's blended pose, and the priority level being blended into it. */
export interface JointTransform {
	position: THREE.Vector3
	quaternion: THREE.Quaternion
	weight: number
	working: {
		position: THREE.Vector3
		quaternion: THREE.Quaternion
		weight: number
		priority: number
	}
}

/** A bare number passed to play() means fadeIn. */
interface PlayParams {
	fadeIn?: number
	fadeOut?: number
	loop?: boolean
	priority?: number
	weight?: number
	speed?: number
	onstop?: (anim: AnimationClip) => void
	/** false, as callers pass a condition. */
	onloop?: ((anim: AnimationClip) => void) | false
}

/** Held in priority order. */
interface PlayingAnimation {
	playing: boolean
	anim: AnimationClip
	loop?: boolean | undefined
	priority: number
	weight: number
	speed: number
	fadeOutDuration: number
	timePosition: number
	previousUpdate: number
	removed?: boolean
	onstop?: (anim: AnimationClip) => void
	onloop?: (anim: AnimationClip) => void
	fadeIn?: { duration: number; elapsed: number }
	fadeOut?: { duration: number; elapsed: number }
}

import * as THREE from "three"
export const RBXAnimator = (() => {
	const bounce = (x: number) =>
		x < 0.36363636
			? 7.5625 * x ** 2
			: x < 0.72727272
				? 7.5625 * (x - 0.54545454) ** 2 + 0.75
				: x < 0.9090909
					? 7.5625 * (x - 0.81818181) ** 2 + 0.9375
					: 7.5625 * (x - 0.95454545) ** 2 + 0.984375

	type Easing = (x: number) => number

	type EasingStyle = readonly [easeIn: Easing, easeOut: Easing, easeInOut: Easing]

	const linear: EasingStyle = [(x: number) => x, (x: number) => x, (x: number) => x]

	const EasingStyles: readonly EasingStyle[] = [
		linear,
		[
			// Constant
			(x: number) => (x > 0 ? 1 : 0),
			(x: number) => (x >= 1 ? 1 : 0),
			(x: number) => (x >= 0.5 ? 1 : 0),
		],
		[
			// Elastic
			(x: number) => -(2 ** (-10 * (1 - x))) * Math.sin(20.944 * (0.925 - x)),
			(x: number) => 2 ** (-10 * x) * Math.sin(20.944 * (x - 0.075)) + 1,
			(x: number) =>
				x < 0.5
					? -0.5 * 2 ** (-10 * (1 - 2 * x)) * Math.sin(13.9626 * (0.8875 - 2 * x))
					: 1 + 0.5 * 2 ** (-10 * (2 * x - 1)) * Math.sin(13.9626 * (2 * x - 1.1125)),
		],
		[
			// Cubic
			(x: number) => 1 - (1 - x) ** 3,
			(x: number) => x ** 3,
			(x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - 4 * (1 - x) ** 3),
		],
		[
			// Bounce
			(x: number) => 1 - bounce(1 - x),
			(x: number) => bounce(x),
			(x: number) => (x < 0.5 ? 0.5 - 0.5 * bounce(1 - 2 * x) : 1 - 0.5 * bounce(2 - 2 * x)),
		],
		[
			// CubicV2
			(x: number) => x ** 3,
			(x: number) => 1 - (1 - x) ** 3,
			(x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - 4 * (1 - x) ** 3),
		],
	]

	const eulerToQuat = (
		x: number,
		y: number,
		z: number,
		order: string | undefined,
	): [number, number, number, number] | undefined => {
		// https://github.com/mrdoob/three.js/blob/master/src/math/Quaternion.js

		const c1 = Math.cos(x / 2)
		const c2 = Math.cos(y / 2)
		const c3 = Math.cos(z / 2)

		const s1 = Math.sin(x / 2)
		const s2 = Math.sin(y / 2)
		const s3 = Math.sin(z / 2)

		switch (order) {
			case "XYZ":
				return [
					s1 * c2 * c3 + c1 * s2 * s3,
					c1 * s2 * c3 - s1 * c2 * s3,
					c1 * c2 * s3 + s1 * s2 * c3,
					c1 * c2 * c3 - s1 * s2 * s3,
				]
			case "YXZ":
				return [
					s1 * c2 * c3 + c1 * s2 * s3,
					c1 * s2 * c3 - s1 * c2 * s3,
					c1 * c2 * s3 - s1 * s2 * c3,
					c1 * c2 * c3 + s1 * s2 * s3,
				]
			case "ZXY":
				return [
					s1 * c2 * c3 - c1 * s2 * s3,
					c1 * s2 * c3 + s1 * c2 * s3,
					c1 * c2 * s3 + s1 * s2 * c3,
					c1 * c2 * c3 - s1 * s2 * s3,
				]
			case "ZYX":
				return [
					s1 * c2 * c3 - c1 * s2 * s3,
					c1 * s2 * c3 + s1 * c2 * s3,
					c1 * c2 * s3 - s1 * s2 * c3,
					c1 * c2 * c3 + s1 * s2 * s3,
				]
			case "YZX":
				return [
					s1 * c2 * c3 + c1 * s2 * s3,
					c1 * s2 * c3 + s1 * c2 * s3,
					c1 * c2 * s3 - s1 * s2 * c3,
					c1 * c2 * c3 - s1 * s2 * s3,
				]
			case "XZY":
				return [
					s1 * c2 * c3 - c1 * s2 * s3,
					c1 * s2 * c3 - s1 * c2 * s3,
					c1 * c2 * s3 + s1 * s2 * c3,
					c1 * c2 * c3 + s1 * s2 * s3,
				]
			default:
				return undefined
		}
	}

	const tempPos = new THREE.Vector3()
	const tempQuat = new THREE.Quaternion()

	const tempPos2 = new THREE.Vector3()
	const tempQuat2 = new THREE.Quaternion()

	/** A FloatCurve's value at time, or undefined before its first key. */
	const sampleCurve = (keyframes: CurveKey[], time: number) => {
		const index = keyframes.findIndex((x) => x.time > time)

		if (index === 0 || keyframes.length === 0) {
			return undefined
		}

		const prev = keyframes[index === -1 ? keyframes.length - 1 : index - 1]
		const next = index === -1 ? null : (keyframes[index] ?? null)

		if (!prev) {
			return undefined
		}

		if (!next || time === prev.time || prev.interpolationMode === 0) {
			return prev.value
		}

		const timediff = next.time - prev.time
		const theta = (time - prev.time) / timediff

		if (prev.interpolationMode === 2) {
			// cubic hermite spline
			const p0 = prev.value
			const m0 = prev.right_tangent * timediff

			const p1 = next.value
			const m1 = next.left_tangent * timediff

			return (
				(2 * theta ** 3 - 3 * theta ** 2 + 1) * p0 +
				(theta ** 3 - 2 * theta ** 2 + theta) * m0 +
				(-2 * theta ** 3 + 3 * theta ** 2) * p1 +
				(theta ** 3 - theta ** 2) * m1
			)
		}

		// linear, also for unknown interpolation modes
		return prev.value * (1 - theta) + next.value * theta
	}

	/** A FaceControls property's NumberPoses at time, or undefined before the first. */
	const sampleFacePoses = (keyframes: FaceKeyframe[], time: number) => {
		const index = keyframes.findIndex((x) => x.time > time)

		if (index === 0 || keyframes.length === 0) {
			return undefined
		}

		const prev = keyframes[index === -1 ? keyframes.length - 1 : index - 1]
		const next = index === -1 ? null : (keyframes[index] ?? null)

		if (!prev) {
			return undefined
		}

		if (!next || time === prev.time) {
			return prev.value
		}

		const style = EasingStyles[prev.easingstyle ?? 0] ?? linear
		const easing = style[prev.easingdir || 0] ?? style[0]
		const theta = easing((time - prev.time) / (next.time - prev.time))

		return prev.value + (next.value - prev.value) * theta
	}

	const playingWeight = (info: PlayingAnimation) =>
		Math.max(0, Math.min(1, info.weight)) *
		(info.fadeIn ? info.fadeIn.elapsed / info.fadeIn.duration : 1) *
		(info.fadeOut ? 1 - info.fadeOut.elapsed / info.fadeOut.duration : 1)

	class Animator {
		declare rootScale: number
		declare animations: PlayingAnimation[]
		declare transforms: Map<string, JointTransform>
		/** FaceControls values the playing animations set, weighted by how much of each they cover. */
		declare faceValues: Map<string, number>
		declare faceWeights: Map<string, number>
		declare onstop?: (anim: AnimationClip) => void
		declare onloop?: (anim: AnimationClip) => void

		static sampleFace(keyframes: FaceKeyframe[] | CurveKey[], time: number, isCurve: boolean) {
			return isCurve
				? sampleCurve(keyframes as CurveKey[], time)
				: sampleFacePoses(keyframes as FaceKeyframe[], time)
		}

		constructor() {
			this.rootScale = 1
			this.animations = []
			this.transforms = new Map()
			this.faceValues = new Map()
			this.faceWeights = new Map()
		}

		stop(info: PlayingAnimation, fadeOut?: number) {
			const index = this.animations.indexOf(info)
			if (index === -1) {
				return
			}

			if (fadeOut && fadeOut > 0) {
				info.fadeOut = {
					duration: fadeOut,
					elapsed: 0,
				}
			} else {
				info.removed = true
				this.animations.splice(index, 1)
			}

			if (info.playing) {
				info.playing = false

				info.onstop?.(info.anim)
				this.onstop?.(info.anim)
			}
		}

		play(anim: AnimationClip, params?: PlayParams | number) {
			if (typeof params === "number") {
				params = { fadeIn: params }
			}

			const info: PlayingAnimation = {
				playing: true,
				anim: anim,

				loop: params?.loop ?? anim.loop,
				priority: params?.priority ?? anim.priority ?? 0,

				weight: params?.weight ?? 1,
				speed: params?.speed ?? 1,

				fadeOutDuration: params?.fadeOut ?? 0,

				timePosition: 0,
				previousUpdate: performance.now(),
			}

			if (params?.onstop) {
				info.onstop = params.onstop
			}
			if (params?.onloop) {
				info.onloop = params.onloop
			}

			if (params?.fadeIn && params.fadeIn > 0) {
				info.fadeIn = {
					duration: params?.fadeIn,
					elapsed: 0,
				}
			}

			const index = this.animations.findIndex((x: PlayingAnimation) => x.priority >= info.priority)

			if (index !== -1) {
				this.animations.splice(index, 0, info)
			} else {
				this.animations.push(info)
			}

			return info
		}

		getJointTransform(parentName: string, name: string) {
			return this.transforms.get(`${parentName}.${name}`)
		}

		update() {
			const time = performance.now()

			// copied, as callbacks can modify animations
			for (const info of this.animations.slice()) {
				if (info.removed) {
					continue
				}

				const delta = (time - info.previousUpdate) / 1e3
				info.previousUpdate = time

				if (!info.playing) {
					if (info.fadeOut) {
						info.fadeOut.elapsed += delta

						if (info.fadeOut.elapsed >= info.fadeOut.duration) {
							this.stop(info, 0)
						}
					}

					continue
				}

				info.timePosition += delta * info.speed

				if (info.timePosition > info.anim.length) {
					if (info.loop) {
						info.timePosition %= info.anim.length
						info.onloop?.(info.anim)
						this.onloop?.(info.anim)
					} else {
						this.stop(info, info.fadeOutDuration)
						continue
					}
				}

				if (info.fadeIn) {
					info.fadeIn.elapsed += delta

					if (info.fadeIn.elapsed >= info.fadeIn.duration) {
						delete info.fadeIn
					}
				}
			}

			const transforms: Record<string, JointTransform> = {}

			// Highest priority first, as each joint keeps what fills it before lower ones get a share.
			for (const info of this.animations.toReversed()) {
				const weight = playingWeight(info)

				if (weight === 0) {
					continue
				}

				for (const [name, keyframes] of Object.entries(info.anim.keyframes)) {
					let transform = transforms[name]

					if (
						transform &&
						(transform.weight >= 1 ||
							(transform.working.weight >= 1 && transform.working.priority !== info.priority))
					) {
						continue
					}

					if (!transform) {
						transform = this.transforms.get(name)

						if (transform) {
							transform.position.set(0, 0, 0)
							transform.quaternion.set(0, 0, 0, 1)
							transform.weight = 0
						} else {
							transform = {
								position: new THREE.Vector3(0, 0, 0),
								quaternion: new THREE.Quaternion(0, 0, 0, 1),
								weight: 0,

								working: {
									position: new THREE.Vector3(0, 0, 0),
									quaternion: new THREE.Quaternion(0, 0, 0, 1),
									weight: 0,
									priority: -1,
								},
							}
						}

						transforms[name] = transform
					}

					if (transform.working.priority !== info.priority) {
						if (transform.working.weight > 0) {
							const newWeight =
								1 - (1 - transform.weight) * (1 - Math.min(1, transform.working.weight))
							const theta = (newWeight - transform.weight) / newWeight

							transform.position.lerp(transform.working.position, theta)
							transform.quaternion.slerp(transform.working.quaternion, theta)
							transform.weight = newWeight

							transform.working.position.set(0, 0, 0)
							transform.working.quaternion.set(0, 0, 0, 1)
							transform.working.weight = 0
						}

						transform.working.priority = info.priority
					}

					if (info.anim.isCurveAnimation) {
						if (Array.isArray(keyframes)) {
							continue
						}

						const pos = { x: 0, y: 0, z: 0 }
						const rot = { x: 0, y: 0, z: 0 }

						const set = (input: Record<string, CurveKey[]>, output: Record<string, number>) => {
							for (const [key, keyframes] of Object.entries(input)) {
								const value = sampleCurve(keyframes, info.timePosition)

								if (value !== undefined) {
									output[key] = value
								}
							}
						}

						// A joint can have a rotation curve without a position one, or the other way.
						if (keyframes.position) {
							set(keyframes.position, pos)
						}
						if (keyframes.rotation) {
							set(keyframes.rotation, rot)
						}

						tempPos.set(pos.x, pos.y, pos.z)
						tempQuat.set(
							...must(
								eulerToQuat(rot.x, rot.y, rot.z, keyframes.rotationOrder),
								"rotation order",
							),
						)
					} else {
						if (!Array.isArray(keyframes)) {
							continue
						}

						const index = keyframes.findIndex((x) => x.time > info.timePosition)

						if (index === 0 || keyframes.length === 0) {
							continue
						}

						const prev = keyframes[index === -1 ? keyframes.length - 1 : index - 1]
						const next = index === -1 ? null : (keyframes[index] ?? null)

						if (!prev) {
							continue
						}

						if (!next || info.timePosition === prev.time) {
							tempPos.set(...prev.pos)
							tempQuat.set(...prev.rot)
						} else {
							const style = EasingStyles[prev.easingstyle ?? 0] ?? linear
							// An unknown direction eases like In.
							const easing = style[prev.easingdir || 0] ?? style[0]
							const theta = easing((info.timePosition - prev.time) / (next.time - prev.time))

							tempPos.set(...prev.pos).lerp(tempPos2.set(...next.pos), theta)
							tempQuat.set(...prev.rot).slerp(tempQuat2.set(...next.rot), theta)
						}
					}

					const newWeight = transform.working.weight + weight
					const theta = (newWeight - transform.working.weight) / newWeight

					transform.working.position.lerp(tempPos, theta)
					transform.working.quaternion.slerp(tempQuat, theta)
					transform.working.weight = newWeight
				}
			}

			this.transforms.clear()

			for (const [name, transform] of Object.entries(transforms)) {
				if (transform.working.weight > 0) {
					const newWeight = 1 - (1 - transform.weight) * (1 - Math.min(1, transform.working.weight))
					const theta = (newWeight - transform.weight) / newWeight

					transform.position.lerp(transform.working.position, theta)
					transform.quaternion.slerp(transform.working.quaternion, theta)
					transform.weight = newWeight

					transform.working.position.set(0, 0, 0)
					transform.working.quaternion.set(0, 0, 0, 1)
					transform.working.weight = 0
					transform.working.priority = -1
				}

				if (transform.weight > 0) {
					transform.position.lerp(tempPos.set(0, 0, 0), 1 - transform.weight)
					transform.quaternion.slerp(tempQuat.set(0, 0, 0, 1), 1 - transform.weight)

					this.transforms.set(name, transform)
				}
			}

			this.updateFace()
		}

		/** Higher priorities fill each property first; what they leave is for lower ones, then the mood. */
		updateFace() {
			this.faceValues.clear()
			this.faceWeights.clear()

			for (let i = this.animations.length; i--;) {
				const info = must(this.animations[i], "animation")
				const tracks = info.anim.faceControls
				const weight = tracks ? playingWeight(info) : 0

				if (!tracks || weight === 0) {
					continue
				}

				for (const [name, keyframes] of Object.entries(tracks)) {
					const covered = this.faceWeights.get(name) ?? 0
					const value = Animator.sampleFace(
						keyframes,
						info.timePosition,
						!!info.anim.isCurveAnimation,
					)

					if (covered >= 1 || value === undefined) {
						continue
					}

					const share = Math.min(weight, 1 - covered)
					this.faceValues.set(name, (this.faceValues.get(name) ?? 0) + value * share)
					this.faceWeights.set(name, covered + share)
				}
			}
		}
	}

	return Animator
})()
