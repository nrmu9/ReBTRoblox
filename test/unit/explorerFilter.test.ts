import { test } from "node:test"
import assert from "node:assert/strict"
import { filterMatches } from "@/engine/explorerFilter"

test("plain words match part of the name or the class, all of them", () => {
	assert.ok(filterMatches(["door"], "Front Door", "Model"))
	assert.ok(filterMatches(["script"], "Opener", "LocalScript"))
	assert.ok(filterMatches(["front", "model"], "Front Door", "Model"))
	assert.ok(!filterMatches(["front", "part"], "Front Door", "Model"))
	assert.ok(filterMatches([], "Anything", "Part"))
})

test("is: takes inherited classes, as Studio's filter does", () => {
	assert.ok(filterMatches(["is:basepart"], "Handle", "MeshPart"))
	assert.ok(filterMatches(["is:basescript"], "Opener", "LocalScript"))
	assert.ok(filterMatches(["is:part"], "Floor", "Part"))
	assert.ok(!filterMatches(["is:basepart"], "Opener", "Script"))
	assert.ok(!filterMatches(["is:part"], "Handle", "MeshPart"))
})

test("classname: is one class exactly", () => {
	assert.ok(filterMatches(["classname:script"], "Opener", "Script"))
	assert.ok(!filterMatches(["classname:script"], "Opener", "LocalScript"))
	assert.ok(filterMatches(["classname:script", "open"], "Opener", "Script"))
	assert.ok(!filterMatches(["classname:script", "close"], "Opener", "Script"))
})
