import { test } from "node:test"
import assert from "node:assert/strict"
import { RBXAnimator } from "@/engine/Avatar/Animator"

const turned = (z: number) => [
	{
		time: 0,
		pos: [0, 0, 0] as [number, number, number],
		rot: [0, 0, z, Math.sqrt(1 - z * z)] as [number, number, number, number],
	},
]

test("A higher priority joint pose wins over a lower one, whichever plays first", () => {
	for (const order of [
		[0, 1],
		[1, 0],
	]) {
		const animator = new RBXAnimator()
		const clips = [
			{ length: 1, priority: 0, keyframes: { "UpperTorso.RightUpperArm": turned(0.1) } },
			{ length: 1, priority: 1, keyframes: { "UpperTorso.RightUpperArm": turned(0.7) } },
		]

		for (const index of order) {
			animator.play(clips[index]!)
		}
		animator.update()

		const transform = animator.getJointTransform("UpperTorso", "RightUpperArm")
		assert.ok(transform)
		assert.ok(Math.abs(transform.quaternion.z - 0.7) < 1e-6)
	}
})

test("Joints a higher priority leaves alone keep the lower priority's pose", () => {
	const animator = new RBXAnimator()
	animator.play({
		length: 1,
		priority: 0,
		keyframes: { "UpperTorso.LeftUpperArm": turned(0.3), "UpperTorso.RightUpperArm": turned(0.1) },
	})
	animator.play({ length: 1, priority: 1, keyframes: { "UpperTorso.RightUpperArm": turned(0.7) } })
	animator.update()

	assert.ok(
		Math.abs((animator.getJointTransform("UpperTorso", "LeftUpperArm")?.quaternion.z ?? 0) - 0.3) < 1e-6,
	)
	assert.ok(
		Math.abs((animator.getJointTransform("UpperTorso", "RightUpperArm")?.quaternion.z ?? 0) - 0.7) < 1e-6,
	)
})
