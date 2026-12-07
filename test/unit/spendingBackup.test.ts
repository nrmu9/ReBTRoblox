import { test } from "node:test"
import assert from "node:assert/strict"
import {
	backupScanState,
	byYear,
	decodeBackup,
	encodeChunk,
	pack,
	planBackup,
	type BackupChunk,
	type BackupPlan,
} from "@/features/spending/backup"
import { newScanState } from "@/features/spending/store"
import type { SpendRecord } from "@/features/spending/data"

const USER = 864
const DAY = 86_400_000

const records: SpendRecord[] = Array.from({ length: 3000 }, (_, i) => ({
	userId: USER,
	id: `token-${i}`,
	kind: "Purchase",
	at: Date.UTC(2023, 0, 1) + i * DAY * 0.4,
	robux: 60 + (i % 9),
	itemName: i % 2 ? "Power Up Machine" : "Green Balloon",
	universeId: 65241,
}))

const chunksOf = async (plan: BackupPlan): Promise<Record<string, BackupChunk>> => {
	const chunks: Record<string, BackupChunk> = {}

	for (const [year, list] of plan.write) {
		chunks[year] = await encodeChunk(list)
	}

	return chunks
}

test("a backup reads back the same history by year, packed small", async () => {
	const done = { ...newScanState(), complete: true, checkedAt: 5 }
	const plan = planBackup(records, { Purchase: done }, undefined, 10)
	const chunks = await chunksOf(plan)

	assert.deepEqual([...plan.write.keys()], [2023, 2024, 2025, 2026])
	assert.deepEqual(await decodeBackup(plan.index, USER, chunks), records)
	assert.equal(plan.index.count, 3000)
	assert.equal(plan.index.savedAt, 10)
	assert.deepEqual(plan.index.scans.Purchase, done)

	const size = Object.values(chunks).reduce((sum, chunk) => sum + chunk.data.length, 0)
	assert.ok(size < JSON.stringify(records).length / 5)
})

test("a save rewrites only the years that changed", async () => {
	const first = planBackup(records, {}, undefined, 1)
	const newest = records.at(-1)
	assert.ok(newest)
	const added = [...records, { ...newest, id: "token-new", at: newest.at + DAY }]
	const second = planBackup(added, {}, first.index, 2)

	assert.deepEqual([...second.write.keys()], [new Date(newest.at).getUTCFullYear()])
	assert.deepEqual(second.remove, [])
	assert.equal(planBackup(records, {}, first.index, 3).write.size, 0)

	const chunks = { ...(await chunksOf(first)), ...(await chunksOf(second)) }
	assert.deepEqual(await decodeBackup(second.index, USER, chunks), [...byYear(added).values()].flat())
})

test("a year no longer in the history is removed", () => {
	const first = planBackup(records, {}, undefined, 1)
	const later = records.filter((record) => new Date(record.at).getUTCFullYear() !== 2023)

	assert.deepEqual(planBackup(later, {}, first.index, 2).remove, [2023])
})

test("the first format still reads back", async () => {
	const legacy = { version: 1, savedAt: 1, count: 5, scans: {}, data: await pack(records.slice(0, 5)) }

	assert.deepEqual(await decodeBackup(legacy, USER), records.slice(0, 5))
	assert.equal(await decodeBackup({ ...legacy, count: 4 }, USER), null)
})

test("a run cut short starts that kind over, as its cursor may be stale", () => {
	const midway = { ...newScanState(), cursor: "abc", catchingUp: true, complete: true, checkedAt: 9 }
	const finished = { ...newScanState(), complete: true, checkedAt: 9 }

	assert.deepEqual(backupScanState(midway), newScanState())
	assert.equal(backupScanState(finished), finished)
})

test("a backup of another user, another format or a damaged one is refused", async () => {
	const plan = planBackup(records.slice(0, 5), {}, undefined, 1)
	const chunks = await chunksOf(plan)
	const [year, chunk] = Object.entries(chunks)[0] ?? []
	assert.ok(year && chunk)

	assert.equal(await decodeBackup(plan.index, USER + 1, chunks), null)
	assert.equal(await decodeBackup({ ...plan.index, version: 3 }, USER, chunks), null)
	assert.equal(await decodeBackup(plan.index, USER, {}), null)
	assert.equal(await decodeBackup(plan.index, USER, { [year]: { ...chunk, count: 4 } }), null)
	assert.equal(
		await decodeBackup(plan.index, USER, { [year]: { ...chunk, data: chunk.data.slice(0, 20) } }),
		null,
	)
	assert.equal(await decodeBackup(null, USER), null)
})
