import { test } from "node:test"
import assert from "node:assert/strict"
import { ServerScan, type ScanSource, type ServerPage } from "@/pageWorld/serverScan"
import type { ServerDetails } from "@/platform/messages"
import { scanText } from "@/features/servers/filterRules"

const REFUSED: ServerDetails = { kind: "refused", status: null, message: null }
const FULL: ServerDetails = { kind: "refused", status: 22, message: null }
const FOUND: ServerDetails = { kind: "unplaced", address: "1.2.3.4" }

/** Servers are numbers, 100 to a page. Every tenth one passes. */
const source = (total: number, changes: Partial<ScanSource> = {}): ScanSource => ({
	loadPage: async (index): Promise<ServerPage> => ({
		data: Array.from({ length: total }, (_, i) => i).slice((index - 1) * 100, index * 100),
		nextPageCursor: index * 100 < total ? "next" : null,
	}),
	lookUp: async (server) => (Number(server) % 10 ? FULL : FOUND),
	passes: (details) => details === FOUND,
	canJudge: (details) => details?.kind === "unplaced",
	onProgress: () => {},
	wait: async () => {},
	...changes,
})

const tick = () => new Promise<void>((resolve) => setTimeout(resolve))

const settle = async (scan: ServerScan) => {
	while (scan.status.state === "looking") {
		await tick()
	}
}

test("a scan pauses once a page is full and picks up from there", async () => {
	const scan = new ServerScan(source(250))
	scan.until(12)
	assert.equal(scan.status.state, "looking")
	await settle(scan)
	assert.equal(scan.status.state, "paused")
	assert.ok(scan.status.checked < 150)

	scan.until(36)
	await settle(scan)
	assert.deepEqual(scan.status, { state: "done", checked: 250, matches: 25, unknown: 225 })
	assert.deepEqual(scan.matches.slice(0, 3), [0, 10, 20])
})

test("a scan reads past a short page", async () => {
	const pages: ServerPage[] = [
		{ data: [1, 10], nextPageCursor: "a" },
		{ data: [], nextPageCursor: "b" },
		{ data: [20, 3] },
	]
	const scan = new ServerScan(source(0, { loadPage: async (index) => pages[index - 1] ?? { data: [] } }))
	scan.until(12)
	await settle(scan)
	assert.deepEqual(scan.matches, [10, 20])
	assert.equal(scan.status.checked, 4)
})

test("a new scan runs while the old one still waits on Roblox", async () => {
	const old = new ServerScan(source(50, { lookUp: () => new Promise(() => {}) }))
	old.until(12)
	await tick()
	old.stop()

	const next = new ServerScan(source(50))
	next.until(12)
	await settle(next)
	assert.equal(next.status.matches, 5)
	assert.equal(old.status.state, "stopped")
})

test("unanswered lookups are asked again after a pause", async () => {
	const asked = new Map<unknown, number>()
	let waits = 0
	const scan = new ServerScan(
		source(20, {
			lookUp: async (server) => {
				const times = (asked.get(server) ?? 0) + 1
				asked.set(server, times)
				return times === 1 ? REFUSED : Number(server) % 10 ? FULL : FOUND
			},
			wait: async () => void waits++,
		}),
	)
	scan.until(12)
	await settle(scan)
	assert.equal(waits, 2)
	assert.deepEqual(scan.status, { state: "done", checked: 20, matches: 2, unknown: 18 })
})

test("a scan Roblox stops answering says so and can go on from the same server", async () => {
	let answering = true
	const scan = new ServerScan(
		source(60, {
			lookUp: async (server) => {
				if (Number(server) === 24) {
					answering = false
				}
				return !answering ? REFUSED : Number(server) % 10 ? FULL : FOUND
			},
		}),
	)
	scan.until(12)
	await settle(scan)
	assert.equal(scan.status.state, "failed")
	assert.equal(scan.status.checked, 24)

	scan.resume()
	assert.equal(scan.over, false)
})

test("a page Roblox won't give ends the scan as failed, not done", async () => {
	const { loadPage } = source(300)
	let refuse = true
	const scan = new ServerScan(
		source(300, {
			loadPage: async (index) => {
				if (index === 2 && refuse) {
					throw new Error("Failed to load")
				}
				return loadPage(index)
			},
		}),
	)
	scan.until(100)
	await settle(scan)
	assert.deepEqual([scan.status.state, scan.status.checked], ["failed", 100])

	refuse = false
	scan.resume()
	scan.until(100)
	await settle(scan)
	assert.deepEqual([scan.status.state, scan.status.checked, scan.matches.length], ["done", 300, 30])
})

test("stopping keeps what was found and continuing goes on", async () => {
	const scan: ServerScan = new ServerScan(
		source(100, {
			onProgress: () => {
				if (scan.status.checked === 36 && !resumed) {
					scan.stop()
				}
			},
		}),
	)
	let resumed = false
	scan.until(12)
	await settle(scan)
	assert.deepEqual([scan.status.state, scan.status.checked, scan.matches.length], ["stopped", 36, 4])

	resumed = true
	scan.resume()
	scan.until(12)
	await settle(scan)
	assert.deepEqual([scan.status.state, scan.status.checked, scan.matches.length], ["done", 100, 10])
})

test("the line above the list", () => {
	assert.equal(
		scanText({ state: "looking", checked: 1240, matches: 1, unknown: 0 }),
		"Checked 1,240 servers, 1 match",
	)
	assert.equal(
		scanText({ state: "done", checked: 30, matches: 0, unknown: 2 }),
		"Checked all 30 servers, 0 matches. 2 couldn't be checked",
	)
})
