import { test } from "node:test"
import assert from "node:assert/strict"
import { ByteLru } from "@/engine/ByteLru"

test("drops the least recently used entries once over budget", () => {
	const lru = new ByteLru<string>(10)
	lru.set("a", "A", 4)
	lru.set("b", "B", 4)
	assert.equal(lru.get("a"), "A")
	lru.set("c", "C", 4)

	assert.equal(lru.get("b"), undefined)
	assert.equal(lru.get("a"), "A")
	assert.equal(lru.get("c"), "C")
	assert.equal(lru.bytes, 8)
})

test("sizes learned later count, and the newest entry stays even when too big", () => {
	const lru = new ByteLru<string>(10)
	lru.set("a", "A")
	lru.set("b", "B")
	lru.resize("b", "B", 6)
	lru.resize("a", "stale", 100)
	assert.equal(lru.bytes, 6)

	lru.set("huge", "H", 50)
	assert.equal(lru.size, 1)
	assert.equal(lru.get("huge"), "H")
})

test("delete with a value only removes that value", () => {
	const lru = new ByteLru<string>(10)
	lru.set("a", "new", 1)
	lru.delete("a", "old")
	assert.equal(lru.get("a"), "new")
	lru.delete("a", "new")
	assert.equal(lru.size, 0)
	assert.equal(lru.bytes, 0)
})
