import { test } from "node:test"
import assert from "node:assert/strict"
import { caughtUp, pageTimes } from "@/features/spending/store"
import { list } from "@/api/check"
import { readTransactionRecord } from "@/api/endpoints/transactions"

const at = (iso: string) => Date.parse(iso)
const pageOf = (raw: unknown[]) => list(readTransactionRecord)(raw) ?? []

test("a page's newest and oldest times skip transactions without one", () => {
	const page = pageOf([
		{ created: "2026-11-20T10:00:00Z" },
		{ created: "not a date" },
		{ created: "2026-11-02T08:30:00Z" },
		null,
		{ id: 5 },
		{ created: "2026-11-11T00:00:00Z" },
	])

	assert.deepEqual(pageTimes(page), {
		newest: at("2026-11-20T10:00:00Z"),
		oldest: at("2026-11-02T08:30:00Z"),
	})
	assert.equal(pageTimes([]), null)
	assert.equal(pageTimes(pageOf([{ created: 5 }])), null)
})

test("a catch-up stops at a record it has, or at what it read before", () => {
	const seenTo = at("2026-11-10T00:00:00Z")

	// Trades that only gave Robux keep no records, so only the times can stop it.
	assert.equal(caughtUp(0, at("2026-11-15T00:00:00Z"), seenTo), false)
	assert.equal(caughtUp(0, at("2026-11-10T00:00:00Z"), seenTo), true)
	assert.equal(caughtUp(0, at("2026-11-01T00:00:00Z"), seenTo), true)
	assert.equal(caughtUp(1, at("2026-11-15T00:00:00Z"), seenTo), true)
	// A state from before seenTo was kept, or a page without times.
	assert.equal(caughtUp(0, at("2026-11-01T00:00:00Z"), undefined), false)
	assert.equal(caughtUp(0, undefined, seenTo), false)
})
