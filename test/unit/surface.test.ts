import { test } from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import { emissiveColor, fillFromPack, parseTexturePack, readSurface } from "@/engine/Avatar/Surface"

test("a masked SurfaceAppearance glows; one without a mask does not", () => {
	const glowing = readSurface({
		ColorMap: "rbxassetid://1",
		EmissiveMaskContent: { SourceType: 1, Uri: "rbxassetid://1" },
		EmissiveStrength: 2,
		EmissiveTint: [1, 0.5, 0],
	})

	assert.deepEqual(glowing.emission, { mask: "rbxassetid://1", strength: 2, tint: [1, 0.5, 0] })
	// The tint is sRGB and three's colours are linear.
	assert.deepEqual(
		emissiveColor(glowing.emission)
			.toArray()
			.map((v) => +v.toFixed(4)),
		[2, 0.4281, 0],
	)

	const plain = readSurface({
		ColorMap: "rbxassetid://1",
		EmissiveMaskContent: { SourceType: 0 },
		EmissiveStrength: 1,
	})
	assert.equal(plain.emission, null)
	assert.deepEqual(emissiveColor(plain.emission, new THREE.Color(1, 1, 1)).toArray(), [0, 0, 0])

	const off = readSurface({
		EmissiveMaskContent: { SourceType: 1, Uri: "rbxassetid://1" },
		EmissiveStrength: 0,
	})
	assert.equal(off.emission, null)
})

test("a SurfaceAppearance's colour, alpha mode and maps are read with defaults", () => {
	const surface = readSurface({ AlphaMode: 1, Color: [0.5, 0.25, 1], NormalMap: " rbxassetid://7 " })

	assert.equal(surface.alphaMode, 1)
	assert.deepEqual(surface.color, [0.5, 0.25, 1])
	assert.equal(surface.normalMap, "rbxassetid://7")
	assert.equal(surface.colorMap, "")
	assert.deepEqual(readSurface({}).color, [1, 1, 1])
})

const PACK = `<roblox>
  <texturepack_version>2</texturepack_version>
  <usage>0</usage>
  <alphamode>0</alphamode>
  <tiling>0</tiling>
  <color>121636119791582</color>
  <normal>129091671316763</normal>
  <metalness>0</metalness>
  <roughness>120533143308513</roughness>
</roblox>`

test("a texture pack names its maps", () => {
	assert.deepEqual(parseTexturePack(PACK), {
		color: "rbxassetid://121636119791582",
		normal: "rbxassetid://129091671316763",
		metalness: "",
		roughness: "rbxassetid://120533143308513",
	})

	assert.equal(parseTexturePack("not a pack"), null)
	assert.equal(parseTexturePack("<roblox></roblox>"), null)
})

test("the pack only fills maps the SurfaceAppearance left empty", () => {
	const surface = readSurface({ NormalMap: "rbxassetid://5", TexturePack: "rbxassetid://9" })
	const filled = fillFromPack(surface, parseTexturePack(PACK)!)

	assert.equal(filled.colorMap, "rbxassetid://121636119791582")
	assert.equal(filled.normalMap, "rbxassetid://5")
	assert.equal(filled.metalnessMap, "")
})
