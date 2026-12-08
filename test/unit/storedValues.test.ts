import { test } from "node:test"
import assert from "node:assert/strict"
import { emptyIndex } from "@/features/itemFacts/parse"
import { readLocalRecord, readStored } from "@/platform/storedValues"

// Values as earlier versions saved them. Each must read back as it was.

test("settings and plain values read as saved", () => {
	const payload = { format: 3, values: { "general.theme": { v: "dark" } }, savedAt: 5 }
	assert.deepEqual(readStored("btrSettings", payload), payload)
	assert.deepEqual(readStored("btrSettings", { format: 3, values: {} }), { format: 3, values: {} })
	assert.equal(readStored("btrSettings", { values: {} }), null)

	assert.equal(readStored("btrSyncJoined", true), true)
	assert.equal(readStored("btrSyncJoined", "yes"), null)
	assert.equal(readStored("activityLevelDismissed", 0), 0)
	assert.deepEqual(readStored("rateLimits", { "/v1/users": 10, bad: "x" }), { "/v1/users": 10 })
	assert.deepEqual(readStored("whatsNew", { from: "4.5.0", to: "4.6.0" }), { from: "4.5.0", to: "4.6.0" })
})

test("only-removed keys and their legacy values pass through", () => {
	const segments = [{ start: 1, end: 2, presence: 1 }]
	assert.equal(readStored("presence:12", segments), segments)
	assert.deepEqual(readStored("settings", { _version: 1 }), { _version: 1 })
	assert.deepEqual(readStored("drawnPictures", { a: 1 }), { a: 1 })
	assert.deepEqual(readStored("drawnPicture:abc", { look: "x", url: "y" }), { look: "x", url: "y" })
})

test("lists keep the entries that read", () => {
	const entry = { at: 1, where: "content", message: "boom", count: 2, version: "4.5.0" }
	assert.deepEqual(readStored("errorLog", [entry, { at: 1 }, null]), [entry])
	assert.deepEqual(readStored("errorLog", [{ ...entry, stack: "at x", page: "/home", first: 0 }]), [
		{ ...entry, stack: "at x", page: "/home", first: 0 },
	])

	const alert = { userId: 5, name: "a", displayName: "A", at: 3 }
	assert.deepEqual(readStored("unfriendAlerts", { 1: [alert, { ...alert, userId: 0 }], 2: "x" }), {
		1: [alert],
	})
	assert.deepEqual(readStored("unfriendAlerts", { 1: [{ ...alert, blocked: true }] }), {
		1: [{ ...alert, blocked: true }],
	})

	const post = { url: "u", date: "d", title: "t", desc: "x" }
	assert.deepEqual(readStored("cachedBlogFeedV3", [post, { url: 1 }]), [post])
	assert.deepEqual(readStored("profileNotes", { 1: { text: "hi", at: 2 }, 2: "x" }), {
		1: { text: "hi", at: 2 },
	})
})

test("a scan status from before earnings reads as not started on them", () => {
	const old = { userId: 1, scanning: false, complete: true, reachedLimit: false, purchases: 40, at: 9 }
	assert.deepEqual(readStored("spendingScan", old), {
		...old,
		earningsComplete: false,
		earningsReachedLimit: false,
		sales: 0,
	})
	assert.equal(readStored("spendingScan", { scanning: true }), null)
})

test("activity notices", () => {
	assert.deepEqual(readStored("activityChanged", { users: null, at: 1 }), { users: null, at: 1 })
	assert.deepEqual(readStored("activityChanged", { users: [1, 2], at: 1, presence: [1], events: [2] }), {
		users: [1, 2],
		at: 1,
		presence: [1],
		events: [2],
	})
	assert.equal(readStored("activityChanged", { at: 1 }), null)
	assert.deepEqual(readStored("activityForceProgress", { done: 1, total: 2, running: true }), {
		done: 1,
		total: 2,
		running: true,
	})
})

test("a stored inventory index is only used when it's whole", () => {
	const index = emptyIndex()
	index.times["1:2"] = [5, null]
	assert.deepEqual(readStored("avatarInventoryTimes.1", index), index)
	assert.equal(readStored("avatarInventoryTimes.1", { times: {}, checkedAt: 0 }), null)
	assert.equal(readStored("avatarInventoryTimes.1", "nope"), null)
	assert.equal(readStored("avatarInventoryTimes.1", undefined), null)

	// Older indexes may lack the cursor and the complete flag.
	const sorts = { recentAdded: { heads: ["a@1"] }, recentEquipped: { heads: [] } }
	assert.deepEqual(readStored("avatarInventoryTimes.1", { times: {}, sorts, checkedAt: 4 }), {
		times: {},
		sorts: {
			recentAdded: { heads: ["a@1"], complete: false, cursor: null },
			recentEquipped: { heads: [], complete: false, cursor: null },
		},
		checkedAt: 4,
	})
})

test("both backup formats read, with their scan states left as stored", () => {
	const scans = { Purchase: { cursor: null, complete: true } }
	const legacy = { version: 1, savedAt: 1, count: 2, scans, data: "abc" }
	assert.deepEqual(readStored("spendingBackup:1", legacy), legacy)

	const index = { version: 2, savedAt: 1, count: 2, scans, years: { 2025: "2:x" } }
	assert.deepEqual(readStored("spendingBackup:1", index), index)
	assert.equal(readStored("spendingBackup:1", { ...index, version: 3 }), null)
	assert.equal(readStored("spendingBackup:1", { ...legacy, count: "2" }), null)

	const chunk = { count: 2, sig: "2:x", data: "abc" }
	assert.deepEqual(readStored("spendingBackupChunk:1:2025", chunk), chunk)
	assert.equal(readStored("spendingBackupChunk:1:2025", { ...chunk, data: null }), null)
	assert.equal(readStored("spendingBackupAt:1", 7), 7)
})

test("local records keep entries with a value", () => {
	assert.deepEqual(
		readLocalRecord({
			a: { value: 1 },
			b: { value: "x", expires: 10 },
			c: { expires: 10 },
			d: { value: null, expires: 1.5 },
		}),
		{ a: { value: 1 }, b: { value: "x", expires: 10 }, d: { value: null } },
	)
	assert.equal(readLocalRecord([]), null)
	assert.deepEqual(readStored("localValues.home", { a: { value: 1 } }), { a: { value: 1 } })
})
