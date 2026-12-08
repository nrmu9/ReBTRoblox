import { test } from "node:test"
import { endpointOf, loadEndpoints } from "@/api"
import { readFriendRequests } from "@/api/endpoints/friends"
import assert from "node:assert/strict"
import {
	DEFAULT_VIEW,
	isDefaultView,
	needsJoinDates,
	readJoinDates,
	readRequests,
	requestOriginText,
	sentText,
	viewRequests,
	type FriendRequest,
} from "@/features/profile/friendRequestFacts"
import { toUserId } from "@/api/ids"

await loadEndpoints()

const requestsOf = (json: unknown) => readRequests(readFriendRequests(json)?.items ?? [])
const joinDatesOf = (json: unknown) => readJoinDates(endpointOf("profiles.insights").parse(json))

const DAY = 24 * 60 * 60e3
const NOW = Date.UTC(2026, 10, 29, 12)

const request = (id: number, extra: Partial<FriendRequest> = {}): FriendRequest => ({
	userId: toUserId(id),
	sentAt: NOW - id * DAY,
	origin: null,
	fromExperience: false,
	mutuals: 0,
	...extra,
})

test("requests give who sent them, when, from where and mutual friends", () => {
	const requests = requestsOf({
		data: [
			{
				id: 156,
				friendRequest: {
					sentAt: "2026-11-20T10:00:00.000Z",
					senderId: 156,
					sourceUniverseId: 2753915549,
					originSourceType: "InGame",
				},
				mutualFriendsList: ["a", "b"],
			},
			{ id: 261, friendRequest: { sentAt: "nonsense", originSourceType: "SomethingNew" } },
			{ id: -1, friendRequest: {} },
			"junk",
		],
	})

	assert.deepEqual(requests, [
		{
			userId: 156,
			// Chicago's 10:00 in November is 16:00 UTC.
			sentAt: Date.parse("2026-11-20T16:00:00.000Z"),
			origin: 2,
			fromExperience: true,
			mutuals: 2,
		},
		{ userId: 261, sentAt: null, origin: null, fromExperience: false, mutuals: 0 },
	])
	assert.deepEqual(requestsOf(null), [])
	assert.deepEqual(requestsOf({ data: "x" }), [])
})

test("origins read as where the request came from", () => {
	assert.equal(requestOriginText(1), "From search")
	assert.equal(requestOriginText(3), "From your profile")
	assert.equal(requestOriginText(null), null)
	assert.equal(requestOriginText(99), null)
})

test("sent times read as how long ago, then as a date", () => {
	assert.equal(sentText(NOW - 10e3, NOW), "Sent just now")
	assert.equal(sentText(NOW - 60e3, NOW), "Sent 1 minute ago")
	assert.equal(sentText(NOW - 5 * 60 * 60e3, NOW), "Sent 5 hours ago")
	assert.equal(sentText(NOW - 3 * DAY, NOW), "Sent 3 days ago")
	assert.ok(/^Sent Oct \d+$/.test(sentText(NOW - 30 * DAY, NOW)))
	assert.ok(/^Sent \w{3} \d+, 2025$/.test(sentText(NOW - 400 * DAY, NOW)))
	assert.equal(sentText(NOW + 5000, NOW), "Sent just now")
})

test("account creation dates come from insights", () => {
	const joined = joinDatesOf({
		userInsights: [
			{
				targetUser: 156,
				profileInsights: [
					{
						insightCase: 6,
						accountCreationDateInsight: { accountCreatedDateTime: { seconds: 100 } },
					},
				],
			},
			{ targetUser: 261, profileInsights: [{ insightCase: 2 }] },
			{ targetUser: "x", profileInsights: [] },
		],
	})

	assert.deepEqual([...joined], [[156, 100e3]])
	assert.equal(joinDatesOf(undefined).size, 0)
})

test("the default view is Roblox's own", () => {
	assert.ok(isDefaultView({ ...DEFAULT_VIEW }))
	assert.ok(!isDefaultView({ ...DEFAULT_VIEW, withMutuals: true }))
	assert.ok(!needsJoinDates(DEFAULT_VIEW))
	assert.ok(needsJoinDates({ ...DEFAULT_VIEW, sort: "oldAccounts" }))
	assert.ok(needsJoinDates({ ...DEFAULT_VIEW, accountDays: -7 }))
})

test("filters keep only the requests that match", () => {
	const requests = [
		request(1, { origin: 2, mutuals: 3 }),
		request(2, { origin: 1 }),
		request(3, { origin: 8, mutuals: 1 }),
		request(4, { origin: null }),
	]
	const facts = {
		joined: new Map([
			[1, NOW - 2 * DAY],
			[2, NOW - 400 * DAY],
			[3, NOW - 40 * DAY],
		]),
		verified: new Set([2]),
	}
	const ids = (view: Partial<typeof DEFAULT_VIEW>) =>
		viewRequests(requests, { ...DEFAULT_VIEW, ...view }, facts, NOW).map((one) => one.userId)

	assert.deepEqual(ids({}), [1, 2, 3, 4])
	assert.deepEqual(ids({ origin: "2" }), [1])
	assert.deepEqual(ids({ origin: "contacts" }), [3])
	assert.deepEqual(ids({ origin: "unknown" }), [4])
	assert.deepEqual(ids({ withMutuals: true }), [1, 3])
	assert.deepEqual(ids({ verifiedOnly: true }), [2])
	assert.deepEqual(ids({ accountDays: -7 }), [1])
	assert.deepEqual(ids({ accountDays: 30 }), [2, 3])
	assert.deepEqual(ids({ accountDays: 365 }), [2])
})

test("sorting puts unknowns last and keeps ties in Roblox's order", () => {
	const requests = [
		request(1, { mutuals: 1 }),
		request(2, { mutuals: 5, sentAt: null }),
		request(3, { mutuals: 1 }),
		request(4, { mutuals: 0 }),
	]
	const facts = {
		joined: new Map([
			[3, 50],
			[1, 10],
		]),
		verified: new Set<number>(),
	}
	const ids = (sort: typeof DEFAULT_VIEW.sort) =>
		viewRequests(requests, { ...DEFAULT_VIEW, sort }, facts, NOW).map((one) => one.userId)

	assert.deepEqual(ids("newest"), [1, 3, 4, 2])
	assert.deepEqual(ids("oldest"), [4, 3, 1, 2])
	assert.deepEqual(ids("mutuals"), [2, 1, 3, 4])
	assert.deepEqual(ids("newAccounts"), [3, 1, 2, 4])
	assert.deepEqual(ids("oldAccounts"), [1, 3, 2, 4])
})
