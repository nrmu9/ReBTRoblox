import { test } from "node:test"
import assert from "node:assert/strict"
import { ApiError } from "@/api/request"
import { runPaced, sendWrite, type WriteAnswer } from "@/features/bulk/run"
import { resultTitle, summary } from "@/features/bulk/dialog"
import { selectedText } from "@/features/bulk/select"
import { readBlocked, readMemberships as fromList } from "@/features/social/parse"
import { endpointOf, loadEndpoints } from "@/api"

await loadEndpoints()

const readMemberships = (json: unknown, me?: number) =>
	fromList(endpointOf("groups.rolesOf").parse(json) ?? [], me)

const blockedOf = (json: unknown) => {
	const page = endpointOf("account.blocked").parse(json)
	return page && readBlocked(page)
}

const failWith =
	(status: number, headers: Headers | null = null) =>
	async () => {
		throw new ApiError("status", "https://friends.roblox.com/", null, status, headers)
	}

test("a 429 or a challenge stops a run, other failures don't", async () => {
	assert.deepEqual(await sendWrite(async () => {}), { ok: true, stop: null })
	assert.deepEqual(await sendWrite(failWith(400)), { ok: false, stop: null })
	assert.deepEqual(await sendWrite(failWith(429)), { ok: false, stop: "rateLimit" })
	assert.deepEqual(await sendWrite(failWith(403, new Headers({ "rblx-challenge-id": "abc" }))), {
		ok: false,
		stop: "challenge",
	})
})

test("writes run one at a time with a pause between, and stop where Roblox says", async () => {
	const order: string[] = []
	const answers: Record<number, WriteAnswer> = {
		1: { ok: true, stop: null },
		2: { ok: false, stop: null },
		3: { ok: false, stop: "rateLimit" },
		4: { ok: true, stop: null },
	}

	const result = await runPaced(
		[1, 2, 3, 4],
		async (id) => {
			order.push(`write ${id}`)
			return answers[id]!
		},
		{
			gap: 500,
			wait: async (ms) => order.push(`wait ${ms}`),
		},
	)

	assert.deepEqual(order, ["write 1", "wait 500", "write 2", "wait 500", "write 3"])
	assert.deepEqual(result, { done: 1, failed: 2, left: 1, stoppedBy: "rateLimit" })
	assert.equal(summary(result), "2 failed, 1 wasn't tried")
})

test("a write that throws is a failed item, not a broken run", async () => {
	const result = await runPaced(
		[1, 2],
		async (id) => {
			if (id === 1) {
				throw new Error("boom")
			}
			return { ok: true, stop: null }
		},
		{ gap: 0, wait: async () => {} },
	)

	assert.deepEqual(result, { done: 1, failed: 1, left: 0, stoppedBy: null })
})

test("cancelling stops before the next write", async () => {
	let cancelled = false
	const result = await runPaced(
		[1, 2, 3],
		async () => {
			cancelled = true
			return { ok: true, stop: null }
		},
		{ gap: 0, cancelled: () => cancelled, wait: async () => {} },
	)

	assert.deepEqual(result, { done: 1, failed: 0, left: 2, stoppedBy: "cancelled" })
	assert.equal(summary({ done: 0, failed: 1, left: 0, stoppedBy: null }), "1 failed")
	assert.equal(summary({ done: 2, failed: 0, left: 0, stoppedBy: null }), "", "the title says it all")
})

test("every bulk bar counts what it picks the same way", () => {
	assert.equal(selectedText(3, ["friend", "friends"]), "3 friends selected")
	assert.equal(selectedText(1, ["community", "communities"]), "1 community selected")
	assert.equal(selectedText(12, ["person", "people"]), "12 people selected")
})

test("a finished run's title says what happened", () => {
	const people = ["person", "people"] as const

	assert.equal(
		resultTitle({ done: 3, failed: 0, left: 0, stoppedBy: null }, 3, "Unfriended", people),
		"Unfriended 3 people",
	)
	assert.equal(
		resultTitle({ done: 1, failed: 1, left: 1, stoppedBy: "rateLimit" }, 3, "Unfriended", people),
		"Unfriended 1 of 3 people",
	)
	assert.equal(
		resultTitle({ done: 1, failed: 0, left: 0, stoppedBy: null }, 1, "Removed", ["badge", "badges"]),
		"Removed 1 badge",
	)
})

test("blocked users are read from either list Roblox gives", () => {
	assert.deepEqual(
		blockedOf({
			data: { blockedUsers: [{ blockedUserId: 5 }, { blockedUserId: "6" }, {}], cursor: "next" },
		}),
		{ ids: [5, 6], cursor: "next" },
	)
	assert.deepEqual(blockedOf({ data: { blockedUserIds: [7, 7, -1], cursor: null } }), {
		ids: [7],
		cursor: "",
	})
	assert.deepEqual(blockedOf({}), { ids: [], cursor: "" })
})

test("memberships keep each community's rank, role and whether it's primary", () => {
	const memberships = readMemberships({
		data: [
			{ group: { id: 7 }, role: { name: "Member", rank: 1 }, isPrimaryGroup: true },
			{ group: { id: 9 }, role: { name: "Owner", rank: 255 } },
			{ group: { id: "x" }, role: { rank: 1 } },
		],
	})

	assert.deepEqual(
		[...memberships],
		[
			[7, { rank: 1, role: "Member", primary: true, owned: false }],
			[9, { rank: 255, role: "Owner", primary: false, owned: false }],
		],
	)
})

test("an owner holding a lower role still counts as owning the community", () => {
	const memberships = readMemberships(
		{
			data: [
				{ group: { id: 7, owner: { userId: 42 } }, role: { name: "Member", rank: 1 } },
				{ group: { id: 9, owner: { userId: 5 } }, role: { name: "Member", rank: 1 } },
			],
		},
		42,
	)

	assert.equal(memberships.get(7)?.owned, true)
	assert.equal(memberships.get(9)?.owned, false)
})
