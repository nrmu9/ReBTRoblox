import { test } from "node:test"
import assert from "node:assert/strict"
import { mergeTables } from "@/pageWorld/mergeTables"

const first = { a: () => 1 }
const second = { b: (text: string) => text }

test("tables merge into one with every function", () => {
	const merged = mergeTables(first, second)
	assert.equal(merged.a(), 1)
	assert.equal(merged.b("x"), "x")
	assert.deepEqual(Object.keys(merged), ["a", "b"])
})

test("a name in two tables doesn't compile", () => {
	// @ts-expect-error a is in both
	const merged = mergeTables(first, second, { a: () => 2 })
	assert.equal(merged.a(), 2, "the last would win, which is why it's refused")
})
