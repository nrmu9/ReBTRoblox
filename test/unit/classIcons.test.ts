import { test } from "node:test"
import assert from "node:assert/strict"
import { iconCandidates } from "@/engine/classIcons"

test("a class's own icon comes first and Studio's generic one last", () => {
	const part = iconCandidates("MeshPart")
	assert.equal(part[0], "MeshPart")
	assert.ok(part.includes("BasePart"))
	assert.equal(part.at(-1), "Class")
	assert.ok(part.indexOf("BasePart") < part.indexOf("Instance"))
})

test("classes Studio draws with a shared icon try that one before their ancestors", () => {
	const value = iconCandidates("StringValue")
	assert.deepEqual(value.slice(0, 2), ["StringValue", "Value"])
	assert.equal(value.at(-1), "Class")

	for (const name of ["KeyframeSequence", "Keyframe", "Pose"]) {
		assert.deepEqual(iconCandidates(name).slice(0, 2), [name, "Animation"])
	}

	assert.deepEqual(iconCandidates("SoundService").slice(0, 2), ["SoundService", "Service"])
})

test("an unknown class falls straight back to the generic icon", () => {
	assert.deepEqual(iconCandidates("NotARealClass"), ["NotARealClass", "Class"])
})
