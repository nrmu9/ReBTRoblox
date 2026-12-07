import { test } from "node:test"
import assert from "node:assert/strict"
import { ApiError } from "@/api/request"
import { markAllUnread, PER_READ_REQUEST, type MarkAllDeps } from "@/features/messages/markAll"

const inbox = (unread: number, perPage = 20) => {
	const messages = Array.from({ length: unread * 2 }, (_, i) => ({ id: i + 1, isRead: i % 2 === 1 }))
	const totalPages = Math.ceil(messages.length / perPage)
	return {
		unreadCount: async () => unread,
		page: async (n: number) => ({
			totalPages,
			collection: messages.slice(n * perPage, (n + 1) * perPage),
		}),
	}
}

const fail = (kind: ConstructorParameters<typeof ApiError>[0], status = 0) =>
	new ApiError(kind, "https://privatemessages.roblox.com/v1/messages/mark-read", null, status)

const noWait: MarkAllDeps["wait"] = async () => {}

test("every unread message is marked in batches the endpoint accepts", async () => {
	const sent: number[][] = []
	const result = await markAllUnread({
		...inbox(45),
		markRead: async (ids) => sent.push(ids),
		wait: noWait,
	})

	assert.equal(result.done, 3)
	assert.equal(result.stoppedBy, null)
	assert.ok(sent.every((ids) => ids.length <= PER_READ_REQUEST))
	assert.equal(new Set(sent.flat()).size, 45)
	assert.ok(sent.flat().every((id) => id % 2 === 1))
})

test("a 400 isn't asked again, and the run still ends", async () => {
	let calls = 0
	const result = await markAllUnread({
		...inbox(30),
		markRead: async () => {
			calls++
			throw fail("status", 400)
		},
		wait: noWait,
	})

	assert.equal(calls, 2)
	assert.deepEqual(result, { done: 0, failed: 2, left: 0, stoppedBy: null })
})

test("a 429 stops the run at once", async () => {
	let calls = 0
	const result = await markAllUnread({
		...inbox(60),
		markRead: async () => {
			calls++
			throw fail("status", 429)
		},
		wait: noWait,
	})

	assert.equal(calls, 1)
	assert.equal(result.stoppedBy, "rateLimit")
	assert.equal(result.left, 2)
})

test("network errors are tried a few times with growing pauses, not forever", async () => {
	let calls = 0
	const waits: number[] = []
	const result = await markAllUnread({
		...inbox(5),
		markRead: async () => {
			calls++
			throw fail("network")
		},
		wait: async (ms) => waits.push(ms),
	})

	assert.equal(calls, 3)
	assert.deepEqual(waits, [2000, 4000])
	assert.equal(result.failed, 1)
})

test("a blocked write ends the run instead of trying every batch", async () => {
	let calls = 0
	const result = await markAllUnread({
		...inbox(60),
		markRead: async () => {
			calls++
			throw fail("blocked")
		},
		wait: noWait,
	})

	assert.equal(calls, 1)
	assert.equal(result.stoppedBy, "cancelled")
})

test("a page that can't be read rejects, so the caller can reset its button", async () => {
	let calls = 0
	await assert.rejects(
		markAllUnread({
			unreadCount: async () => 3,
			page: async () => {
				calls++
				throw fail("network")
			},
			markRead: async () => {
				throw new Error("nothing should be written")
			},
			wait: noWait,
		}),
	)
	assert.equal(calls, 3)
})
