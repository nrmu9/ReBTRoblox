import * as THREE from "three"

const sources = new WeakMap<HTMLImageElement, THREE.Texture<HTMLImageElement>["source"]>()

export const imageTexture = (img: HTMLImageElement): THREE.Texture => {
	const texture = new THREE.Texture(img)
	const shared = sources.get(img)

	if (shared) {
		texture.source = shared
		// Not needsUpdate, which would upload the shared image again.
		texture.version++
	} else {
		sources.set(img, texture.source)
		texture.needsUpdate = true
	}

	return texture
}
