import { test } from "node:test"
import assert from "node:assert/strict"
import { isFiltering, serverPasses, type ServerFilter } from "@/features/servers/filterRules"
import type { ServerDetails } from "@/platform/messages"
import { HOUR } from "@/util/time"

const NOW = 1_800_000_000_000
const ANY: ServerFilter = { region: "", uptime: "", version: "", latest: 0 }

const server = (city: string, startedAt: number | null, placeVersion: number | null): ServerDetails => ({
	kind: "located",
	address: "1.2.3.4",
	location: { city, country: { name: "Germany", code: "DE" } },
	info: {
		jobId: "job",
		placeId: 1,
		dataCenterId: null,
		placeVersion,
		startedAt,
		rccVersion: null,
		channel: null,
		privateServerOwnerId: null,
	},
})

test("the uptime sorts alone don't filter", () => {
	assert.equal(isFiltering(ANY), false)
	assert.equal(isFiltering({ ...ANY, uptime: "newest" }), false)
	assert.equal(isFiltering({ ...ANY, uptime: "under1h" }), true)
	assert.equal(isFiltering({ ...ANY, region: "Frankfurt, DE" }), true)
})

test("a server passes only every chosen filter", () => {
	const fresh = server("Frankfurt", NOW - HOUR / 2, 40)
	const filter: ServerFilter = { region: "Frankfurt, DE", uptime: "under1h", version: "latest", latest: 40 }

	assert.equal(serverPasses(fresh, filter, NOW), true)
	assert.equal(serverPasses(server("Paris", NOW - HOUR / 2, 40), filter, NOW), false)
	assert.equal(serverPasses(server("Frankfurt", NOW - 2 * HOUR, 40), filter, NOW), false)
	assert.equal(serverPasses(server("Frankfurt", NOW - HOUR / 2, 39), filter, NOW), false)
})

test("a server not looked up fails any filter but passes none", () => {
	assert.equal(serverPasses(null, ANY, NOW), true)
	assert.equal(serverPasses(null, { ...ANY, region: "Frankfurt, DE" }, NOW), false)
	assert.equal(
		serverPasses({ kind: "refused", status: 403, message: null }, { ...ANY, version: "40" }, NOW),
		false,
	)
})
