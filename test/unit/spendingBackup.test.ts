import { test } from "node:test"
import assert from "node:assert/strict"
import { backupScanState, decodeBackup, encodeBackup } from "@/features/spending/backup"
import { newScanState } from "@/features/spending/store"
import type { SpendRecord } from "@/features/spending/data"

const USER = 864

const records: SpendRecord[] = Array.from({ length: 3000 }, (_, i) => ({
	userId: USER,
	id: `token-${i}`,
	kind: "Purchase",
	at: 1_700_000_000_000 + i * 60_000,
	robux: 60 + (i % 9),
	itemName: i % 2 ? "Power Up Machine" : "Green Balloon",
	universeId: 65241,
}))

test("a backup reads back the same history, packed small", async () => {
	const done = { ...newScanState(), complete: true, checkedAt: 5 }
	const backup = await encodeBackup(records, { Purchase: done }, 10)

	assert.deepEqual(await decodeBackup(backup, USER), records)
	assert.equal(backup.count, 3000)
	assert.equal(backup.savedAt, 10)
	assert.deepEqual(backup.scans.Purchase, done)
	assert.ok(backup.data.length < JSON.stringify(records).length / 5)
})

test("a run cut short starts that kind over, as its cursor may be stale", () => {
	const midway = { ...newScanState(), cursor: "abc", catchingUp: true, complete: true, checkedAt: 9 }
	const finished = { ...newScanState(), complete: true, checkedAt: 9 }

	assert.deepEqual(backupScanState(midway), newScanState())
	assert.equal(backupScanState(finished), finished)
})

test("a backup of another user, another format or a damaged one is refused", async () => {
	const backup = await encodeBackup(records.slice(0, 5), {}, 1)

	assert.equal(await decodeBackup(backup, USER + 1), null)
	assert.equal(await decodeBackup({ ...backup, version: 2 }, USER), null)
	assert.equal(await decodeBackup({ ...backup, count: 4 }, USER), null)
	assert.equal(await decodeBackup({ ...backup, data: backup.data.slice(0, 20) }, USER), null)
	assert.equal(await decodeBackup(null, USER), null)
})
