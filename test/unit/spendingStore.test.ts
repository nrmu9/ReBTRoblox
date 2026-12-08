import { test } from "node:test"
import assert from "node:assert/strict"
import { newScanState, readPendingState, readScanState, readSpendRecord } from "@/features/spending/store"

test("stored transactions read as they were saved", () => {
	const purchase = {
		userId: 1,
		id: "token",
		kind: "Purchase",
		at: 10,
		robux: 50,
		itemId: 2,
		itemName: "Hat",
		itemType: "Asset",
		creatorId: 3,
		creatorType: "Group",
		creatorName: "Makers",
		universeId: 4,
		placeId: 5,
		gameName: "Game",
	}
	const refund = {
		userId: 1,
		id: "t:Returned",
		kind: "Returned",
		at: 11,
		robux: 5,
		transferId: "x",
		refund: true,
	}
	const sale = { userId: 1, id: "s", kind: "Sale", at: 12, robux: 7 }

	assert.deepEqual(readSpendRecord(purchase), purchase)
	assert.deepEqual(readSpendRecord(refund), refund)
	assert.deepEqual(readSpendRecord(sale), sale)
	assert.equal(readSpendRecord({ ...sale, kind: "Unknown" }), null)
	assert.equal(readSpendRecord({ ...sale, robux: "7" }), null)
	assert.equal(readSpendRecord({ ...purchase, creatorType: "Team" }), null)
})

test("scan states saved before a field existed take its default", () => {
	const old = {
		cursor: "abc",
		catchingUp: false,
		complete: true,
		reachedLimit: false,
		checkedAt: 5,
		failedRuns: 0,
	}

	assert.deepEqual({ ...newScanState(), ...readScanState(old) }, old)
	assert.deepEqual(
		{ ...newScanState(), ...readScanState({ cursor: null, complete: true, seenTo: 9 }) },
		{ ...newScanState(), complete: true, seenTo: 9 },
	)
	assert.deepEqual(readScanState(undefined), {})
	assert.deepEqual(
		readPendingState({ checkedAt: 3, hold: { min: 1, max: null }, pending: [{ at: 1, robux: 2 }] }),
		{
			checkedAt: 3,
			hold: { min: 1, max: null },
			pending: [{ at: 1, robux: 2 }],
		},
	)
	assert.deepEqual(readPendingState({ checkedAt: 3, hold: null, pending: [] }), {
		checkedAt: 3,
		hold: null,
		pending: [],
	})
})
