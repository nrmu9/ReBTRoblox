import * as THREE from "three"

/** A WrapTarget's or WrapLayer's cage origin and, from there, the origin of the file it was made in. */
export interface ImportFrame {
	cageOrigin: THREE.Matrix4
	importOrigin: THREE.Matrix4
}

const layerOrigin = new THREE.Matrix4()
const bonePlaced = new THREE.Matrix4()

/**
 * Where Roblox leaves a layered accessory's part: with its import origin on that of the body part it attaches to.
 * `part` is that body part's CFrame. `bone` is the bones the attachment sits under, if any. `partScale` is the part's scale.
 */
export const placeLayeredPart = (
	out: THREE.Matrix4,
	part: THREE.Matrix4,
	bone: THREE.Matrix4 | null | undefined,
	partScale: THREE.Vector3,
	target: ImportFrame,
	layer: ImportFrame,
) => {
	out.copy(part)

	// Roblox measures the attachment from the part but welds it under its bone, so the bone's offset stays.
	if (bone) {
		bonePlaced.copy(bone)
		bonePlaced.elements[12] *= partScale.x
		bonePlaced.elements[13] *= partScale.y
		bonePlaced.elements[14] *= partScale.z
		out.multiply(bonePlaced)
	}

	// The origins keep their size whatever the scale.
	layerOrigin.multiplyMatrices(layer.cageOrigin, layer.importOrigin).invert()
	return out.multiply(target.cageOrigin).multiply(target.importOrigin).multiply(layerOrigin)
}
