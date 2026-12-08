import { test } from "node:test"
import assert from "node:assert/strict"
import { loadEndpoints, type EndpointName } from "@/api"
import type { Endpoint } from "@/api/endpoint"
import { classify } from "../e2e/lib/policy.js"

const ENDPOINTS = await loadEndpoints()

// Any param an address needs reads as 1, so each endpoint gives a sample address.
const ANY_PARAMS = new Proxy({}, { get: () => 1 })

// Asking gamejoin acts as Roblox's client, so the harness treats it as a write for tests to fake.
const FAKED = new Set<EndpointName>([
	"gamejoin.serverInstance",
	"gamejoin.privateServer",
	"gamejoin.friendServer",
	"gamejoin.anyServer",
])

const posts = () =>
	Object.entries(ENDPOINTS).flatMap(([group, endpoints]) =>
		Object.entries(endpoints as Record<string, Endpoint<unknown, unknown>>)
			.filter(([, endpoint]) => endpoint.method && endpoint.method !== "GET")
			.map(([key, endpoint]) => ({
				name: `${group}.${key}` as EndpointName,
				endpoint,
				url: endpoint.url(ANY_PARAMS),
			})),
	)

test("the e2e harness replays every read-only POST in the registry", () => {
	const lookups = posts().filter(({ endpoint }) => !endpoint.write)
	assert.ok(lookups.length > 5)

	const missing = lookups
		.filter(({ name, url }) => !FAKED.has(name) && classify("POST", url) !== "read")
		.map(({ name, url }) => `${name} ${url}`)

	assert.deepEqual(missing, [], "missing from READ_POSTS in test/e2e/lib/policy.js")
})

test("the e2e harness never sends a registered write", () => {
	for (const { name, endpoint, url } of posts().filter(({ endpoint }) => endpoint.write)) {
		const method = endpoint.method ?? "POST"
		assert.ok(classify(method, url) !== "read", `${name} (${method} ${url}) is allowed by READ_POSTS`)
	}
})
