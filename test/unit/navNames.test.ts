import { test } from "node:test"
import assert from "node:assert/strict"
import { MAX_NAME_LENGTH, readName } from "@/features/navigation/settings"

test("menu names lose extra spaces and stop at the limit", () => {
	assert.equal(readName("  Catalog \n of  items "), "Catalog of items")
	assert.equal(readName("x".repeat(100))?.length, MAX_NAME_LENGTH)
})

test("an empty name or anything else than text is no name", () => {
	assert.equal(readName("   "), null)
	assert.equal(readName(7), null)
	assert.equal(readName(null), null)
})
