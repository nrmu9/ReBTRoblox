import { test } from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import { placeLayeredPart } from "@/engine/Avatar/layeredPart"

const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)

// R15+ Rthro Stylized Fit Man's head and brow, as their assets give them.
const head = { cageOrigin: at(0, -0.02279, 0.0039), importOrigin: at(0, -2.636, 0.01052) }
const brow = { cageOrigin: at(0, -0.17748, 0.48691), importOrigin: at(0, -4.2136, 0.01681) }
const headBase = at(0, -0.23813, 0.03667)

const placed = (part: THREE.Matrix4, bone: THREE.Matrix4 | null, scale: number) =>
	new THREE.Vector3().setFromMatrixPosition(
		placeLayeredPart(new THREE.Matrix4(), part, bone, new THREE.Vector3(scale, scale, scale), head, brow),
	)

const near = (actual: THREE.Vector3, expected: [number, number, number]) => {
	for (const [i, value] of actual.toArray().entries()) {
		assert.ok(
			Math.abs(value - expected[i]!) < 1e-5,
			`${actual.toArray().join(",")} is not ${expected.join(",")}`,
		)
	}
}

test("a layered part's import origin lands on its body part's", () => {
	near(placed(new THREE.Matrix4(), null, 1), [
		0,
		-0.02279 - 2.636 + 0.17748 + 4.2136,
		0.0039 + 0.01052 - 0.48691 - 0.01681,
	])
})

test("the bone over the attachment moves the part by its offset, scaled with the body part", () => {
	near(placed(new THREE.Matrix4(), headBase, 1), [0, 1.49416, -0.45263])
	near(placed(new THREE.Matrix4(), headBase, 0.9), [0, 1.49416 + 0.023813, -0.45263 - 0.003667])
})

test("origins keep their size when the body part scales", () => {
	near(placed(new THREE.Matrix4(), null, 0.9), [0, 1.73229, -0.4893])
})

test("the body part's CFrame carries the whole placement", () => {
	const part = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(1, 5, 0)
	near(placed(part, null, 1), [1, 5 + 1.73229, 0.4893])
})
