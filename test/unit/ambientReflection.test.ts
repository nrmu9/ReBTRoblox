import { test } from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import { withoutAmbientReflection } from "@/engine/ambientReflection"

test("three's ambient reflection is still where we take it out", () => {
	const chunk = THREE.ShaderChunk.lights_pars_begin
	const uses = (text: string) => text.split("getAmbientLightIrradiance( ambientLightColor )").length - 1

	assert.equal(uses(chunk), 1)
	assert.equal(uses(withoutAmbientReflection(chunk)), 0)
})
