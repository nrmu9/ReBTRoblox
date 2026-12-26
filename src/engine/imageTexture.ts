import * as THREE from "three"

const sources = new WeakMap<HTMLImageElement, THREE.Texture<HTMLImageElement>["source"]>()

export const imageTexture = (img: HTMLImageElement): THREE.Texture => {
	const texture = new THREE.Texture(img)
	const shared = sources.get(img)

	// Before the shared source goes in, as this marks the current one for another upload.
	texture.needsUpdate = true

	if (shared) {
		texture.source = shared
	} else {
		sources.set(img, texture.source)
	}

	return texture
}
