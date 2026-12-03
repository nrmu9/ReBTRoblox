import { test } from "node:test"
import assert from "node:assert/strict"
import { createPace, type PaceState } from "@/features/spending/pace"
import { bucketOf } from "@/platform/rateLimit"
import { balanceSince } from "@/features/spending/insightsSource"
import type { SpendRecord } from "@/features/spending/data"

const MINUTE = 60e3

/** A pace on a clock that only moves when it waits, with the times pages were read. */
const start = (kept: PaceState | null = null) => {
	let now = 1e9
	let awake = 0
	let saved = kept
	const pace = createPace({
		load: async () => saved,
		save: (state) => {
			saved = state
		},
		stayAwake: async () => void awake++,
		wait: async (ms) => {
			assert.ok(ms <= 10e3, "Chrome stops a background idle for longer")
			now += ms
		},
		now: () => now,
	})

	return {
		pace,
		now: () => now,
		saved: () => saved,
		awake: () => awake,
		later: (ms: number) => (now += ms),
		read: async (count: number) => {
			const times: number[] = []

			for (let i = 0; i < count; i++) {
				await pace.turn()
				times.push(now)
			}

			return times
		},
	}
}

const mostInAMinute = (times: readonly number[]) =>
	Math.max(...times.map((from) => times.filter((at) => at >= from && at < from + MINUTE).length))

test("pages stay under Roblox's 5 a minute, across kinds and runs", async () => {
	const { read, awake } = start()
	const times = await read(20)

	assert.equal(times[1]! - times[0]!, 15e3)
	assert.ok(mostInAMinute(times) <= 4)
	assert.ok(awake() >= 19)
})

test("most of the limit is left to an open transactions page", async () => {
	const { pace, read, later } = start()
	await read(1)
	later(MINUTE)
	pace.pageAsked()
	const times = await read(3)

	assert.ok(mostInAMinute(times) <= 2)
})

test("a page turned away rests the scan, longer each time, and the rest outlives the background", async () => {
	const { pace, later, saved, now } = start()
	await pace.limited(5e3)
	assert.equal(await pace.resting(), true)
	assert.equal(saved()!.restUntil - now(), 2 * MINUTE)

	const reborn = start(saved())
	assert.equal(await reborn.pace.resting(), true)

	later(3 * MINUTE)
	assert.equal(await pace.resting(), false)
	await pace.limited(0)
	assert.equal(saved()!.restUntil - now(), 4 * MINUTE)

	for (let i = 0; i < 9; i++) {
		await pace.limited(0)
	}

	assert.equal(saved()!.restUntil - now(), 30 * MINUTE)
	await pace.limited(45 * MINUTE)
	assert.equal(saved()!.restUntil - now(), 45 * MINUTE, "as long as Roblox asks")

	await pace.answered()
	assert.equal(await pace.resting(), false)
})

test("a limit on one of apis.roblox.com's services leaves the others alone", () => {
	const of = (url: string) => bucketOf(new URL(url))

	assert.equal(
		of("https://apis.roblox.com/transaction-records/v1/users/1/transactions?limit=100"),
		of("https://apis.roblox.com/transaction-records/v1/users/1/transaction-types"),
	)
	assert.ok(
		of("https://apis.roblox.com/transaction-records/v1/users/1/transactions") !==
			of("https://apis.roblox.com/profile-insights-api/v1/multiProfileInsights"),
	)
	assert.equal(of("https://users.roblox.com/v1/users"), "users.roblox.com")
})

test("a balance read earlier is brought up to the newest transactions, sales aside", () => {
	const record = (kind: SpendRecord["kind"], at: number, robux: number): SpendRecord => ({
		userId: 1,
		id: `${kind}${at}`,
		kind,
		at,
		robux,
	})

	assert.equal(
		balanceSince(1000, 50, [
			record("Purchase", 40, 300),
			record("Purchase", 60, 100),
			record("Sale", 60, 500),
			record("CurrencyPurchase", 70, 400),
		]),
		1300,
	)
})
