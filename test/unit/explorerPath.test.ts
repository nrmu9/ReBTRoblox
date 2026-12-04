import { test } from "node:test"
import assert from "node:assert/strict"
import { luauPath } from "@/engine/explorerPath"

test("plain names join with dots", () => {
	assert.equal(
		luauPath(["Robloxclassicred", "Handle", "HatAttachment"]),
		"Robloxclassicred.Handle.HatAttachment",
	)
	assert.equal(luauPath(["Model"]), "Model")
})

test("names Luau can't dot into are indexed with strings", () => {
	assert.equal(luauPath(["Model", "Hat Attachment"]), 'Model["Hat Attachment"]')
	assert.equal(luauPath(["Model", "1st"]), 'Model["1st"]')
	assert.equal(luauPath(["Model", "end", "Part"]), 'Model["end"].Part')
	assert.equal(luauPath(["Model", 'say "hi"\\']), 'Model["say \\"hi\\"\\\\"]')
	assert.equal(luauPath(["Model", "a\nb"]), 'Model["a\\10b"]')
})

test("the root keeps its name as it is", () => {
	assert.equal(luauPath(["My Model", "Part"]), "My Model.Part")
})
