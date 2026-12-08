"use strict"

// Checks dev/typeAudit.js's ratchet: counts may only go down, and --update never raises the baseline.

const assert = require("node:assert/strict")
const { compare, lowered } = require("./typeAudit")

const baseline = { asCast: 10, asUnknownAs: 2, nonNull: 5 }
const clean = { asCast: 10, asUnknownAs: 2, nonNull: 5, anyBindings: 0, anyExpressions: 0 }

assert.deepEqual(compare(clean, baseline), [], "the baseline itself passes")
assert.deepEqual(compare({ ...clean, asCast: 9, nonNull: 0 }, baseline), [], "fewer passes")

assert.deepEqual(compare({ ...clean, asCast: 11 }, baseline), ["asCast went up from 10 to 11"])
assert.deepEqual(compare({ ...clean, asUnknownAs: 3, nonNull: 6 }, baseline), [
	"asUnknownAs went up from 2 to 3",
	"nonNull went up from 5 to 6",
])
assert.equal(compare({ ...clean, anyExpressions: 1 }, baseline).length, 1, "any fails whatever the baseline")
assert.equal(compare({ ...clean, anyBindings: 2 }, baseline).length, 1)
assert.deepEqual(compare(clean, {}), [
	"asCast went up from 0 to 10",
	"asUnknownAs went up from 0 to 2",
	"nonNull went up from 0 to 5",
])

assert.deepEqual(lowered({ ...clean, asCast: 7, nonNull: 0 }, baseline), {
	asCast: 7,
	asUnknownAs: 2,
	nonNull: 0,
})
assert.deepEqual(lowered({ ...clean, asCast: 12 }, baseline), baseline, "update never raises")
assert.deepEqual(
	lowered(clean, {}),
	{ asCast: 10, asUnknownAs: 2, nonNull: 5 },
	"a missing count starts at the current one",
)

console.log("type audit ratchet as expected")
