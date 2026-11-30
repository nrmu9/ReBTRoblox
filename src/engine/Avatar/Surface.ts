import * as THREE from "three"

type RGB = [number, number, number]

export interface Emission {
	mask: string
	strength: number
	tint: RGB
}

export interface Surface {
	alphaMode: number
	color: RGB
	colorMap: string
	normalMap: string
	roughnessMap: string
	metalnessMap: string
	texturePack: string
	emission: Emission | null
}

export interface TexturePack {
	color: string
	normal: string
	metalness: string
	roughness: string
}

// A Content property is {SourceType, Uri}; 1 means it holds a url.
const uriOf = (value: unknown): string => {
	if (typeof value === "string") {
		return value.trim()
	}

	const content = value as { SourceType?: unknown; Uri?: unknown } | null
	return content?.SourceType === 1 && typeof content.Uri === "string" ? content.Uri.trim() : ""
}

const rgb = (value: unknown, fallback: RGB): RGB =>
	Array.isArray(value) && value.length === 3 && value.every((x) => Number.isFinite(+x))
		? [+value[0], +value[1], +value[2]]
		: fallback

/** A SurfaceAppearance instance, whose properties are its own fields. */
export const readSurface = (instance: object): Surface => {
	const inst = instance as Readonly<Record<string, unknown>>
	const mask = uriOf(inst["EmissiveMaskContent"] ?? inst["EmissiveMask"])
	const strength = Number(inst["EmissiveStrength"] ?? 1)

	return {
		alphaMode: Number(inst["AlphaMode"] ?? 0),
		color: rgb(inst["Color"], [1, 1, 1]),
		colorMap: uriOf(inst["ColorMap"]),
		normalMap: uriOf(inst["NormalMap"]),
		roughnessMap: uriOf(inst["RoughnessMap"]),
		metalnessMap: uriOf(inst["MetalnessMap"]),
		texturePack: uriOf(inst["TexturePack"]),
		// Without a mask nothing glows, whatever the strength says.
		emission:
			mask && Number.isFinite(strength) && strength > 0
				? { mask, strength, tint: rgb(inst["EmissiveTint"], [1, 1, 1]) }
				: null,
	}
}

const PACK_FIELD = /<(color|normal|metalness|roughness)>\s*(\d+)\s*<\/\1>/g

/** A TexturePack asset is a small xml file naming one image id per map. */
export const parseTexturePack = (text: string): TexturePack | null => {
	if (typeof text !== "string" || !text.includes("<roblox")) {
		return null
	}

	const pack: TexturePack = { color: "", normal: "", metalness: "", roughness: "" }

	for (const [, field, id] of text.matchAll(PACK_FIELD)) {
		if (id !== "0") {
			pack[field as keyof TexturePack] = `rbxassetid://${id}`
		}
	}

	return pack.color || pack.normal || pack.metalness || pack.roughness ? pack : null
}

/** Maps the SurfaceAppearance left empty, filled from its pack. */
export const fillFromPack = (surface: Surface, pack: TexturePack): Surface => ({
	...surface,
	colorMap: surface.colorMap || pack.color,
	normalMap: surface.normalMap || pack.normal,
	roughnessMap: surface.roughnessMap || pack.roughness,
	metalnessMap: surface.metalnessMap || pack.metalness,
})

/** The glow, as three's emissive colour: tint times strength. */
export const emissiveColor = (emission: Emission | null, out = new THREE.Color()) =>
	emission
		? out.setRGB(
				emission.tint[0] * emission.strength,
				emission.tint[1] * emission.strength,
				emission.tint[2] * emission.strength,
			)
		: out.setRGB(0, 0, 0)

const SURFACE_EMISSION = `
#ifdef USE_EMISSIVEMAP
	totalEmissiveRadiance *= texture2D(emissiveMap, vEmissiveMapUv).r * diffuseColor.rgb;
#endif
`

const patchEmission = (shader: { fragmentShader: string }) => {
	shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", SURFACE_EMISSION)
}

const emissionKey = () => "btr-surface-emission"

/** Roblox's mask decides where the surface glows, and it glows in its own colour. */
export const useSurfaceEmission = (material: THREE.MeshStandardMaterial) => {
	material.onBeforeCompile = patchEmission
	material.customProgramCacheKey = emissionKey
}
