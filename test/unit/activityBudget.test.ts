import { test } from "node:test"
import assert from "node:assert/strict"
import { averageJson, estimateBytes, INDEX_BYTES, levelOf, mayRecord } from "@/features/activity/budget"
import { trackedUsageText } from "@/features/activity/data"

const MB = 1024 * 1024

test("a full tracked-count budget stops only tracked counts", () => {
	const limits = { activity: 250 * MB, samples: 100 * MB }
	const sizes = { activity: 10 * MB, samples: 100 * MB }

	assert.equal(mayRecord("sample", sizes, limits), false)
	assert.equal(mayRecord("activity", sizes, limits), true)
})

test("a full activity limit leaves tracked counts recording", () => {
	const limits = { activity: 100 * MB, samples: 100 * MB }

	assert.equal(mayRecord("activity", { activity: 100 * MB, samples: 0 }, limits), false)
	assert.equal(mayRecord("sample", { activity: 100 * MB, samples: 0 }, limits), true)
})

test("no limit never stops recording", () => {
	const limits = { activity: 0, samples: 0 }
	const sizes = { activity: 5000 * MB, samples: 5000 * MB }

	assert.equal(mayRecord("activity", sizes, limits), true)
	assert.equal(mayRecord("sample", sizes, limits), true)
	assert.equal(levelOf(5000 * MB, 0), 0)
})

test("levels warn at 80 percent and stop at the limit", () => {
	assert.equal(levelOf(79, 100), 0)
	assert.equal(levelOf(80, 100), 1)
	assert.equal(levelOf(100, 100), 2)
})

test("sizes are estimated from counts and the newest records' size", () => {
	assert.equal(averageJson([], 90), 90)
	assert.equal(averageJson([{ a: 1 }, { abc: 12 }], 0), (7 + 10) / 2)
	assert.equal(estimateBytes(1000, 100, 4), 1000 * (100 + 4 * INDEX_BYTES))
})

test("the tracked usage line says when counts are no longer saved", () => {
	const usage = {
		bytes: 0,
		limitBytes: 0,
		presence: 0,
		events: 0,
		oldest: null,
		samples: 10,
		sampleBytes: 100 * MB,
		sampleLimitBytes: 100 * MB,
	}

	assert.ok(trackedUsageText(usage).includes("New counts aren't saved"))
	assert.ok(!trackedUsageText({ ...usage, sampleBytes: 10 * MB }).includes("saved until"))
	assert.equal(trackedUsageText({ ...usage, sampleLimitBytes: 0 }), "Tracked counts use 100 MB.")
})
