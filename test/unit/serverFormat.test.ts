import { test } from "node:test"
import assert from "node:assert/strict"
import {
	formatUptime,
	fullBlock,
	joinAddress,
	parseJoinInfo,
	parseLaunch,
	performanceOf,
	serverBlock,
	wantsServerLookups,
	isFullStatus,
	isUnitedStates,
	countryName,
	addressOf,
	joinInfoOf,
	locationOf,
	unlocatedReason,
} from "@/features/servers/format"

test("both of Roblox's full statuses read as full", () => {
	assert.equal(isFullStatus(6), true)
	assert.equal(isFullStatus(22), true)
	assert.equal(isFullStatus(5), false)
	assert.equal(isFullStatus(null), false)
	assert.equal(serverBlock(6), "full")
})

test("US data centers rented from AWS read as the United States", () => {
	const aws = {
		city: "Ashburn",
		region: { name: "Virginia", code: "VA" },
		country: { name: "United States (AWS)", code: "US" },
	}

	assert.equal(isUnitedStates(aws), true)
	assert.equal(countryName(aws), "United States")
	assert.equal(isUnitedStates({ city: "Paris", country: { name: "France", code: "FR" } }), false)
})

const JOB = "2143ef5d-85e0-452a-b634-c61a80a4e5f7"
const CODE = "11111111-2222-3333-4444-000000000001"

/** A launch link the way Roblox's launcher builds it. */
const launchLink = (params: string, mode = "play") =>
	`roblox-player:1+launchmode:${mode}+gameinfo:abc+launchtime:1+placelauncherurl:${encodeURIComponent(
		`https://www.roblox.com/Game/PlaceLauncher.ashx?${params}`,
	)}+robloxLocale:en_us`

test("a join answer's server is read, and whatever is missing stays null", () => {
	const script = {
		UdmuxEndpoints: [{ Address: "128.116.44.33", Port: 1 }],
		MachineAddress: "10.0.0.1",
		GameId: JOB.toUpperCase(),
		PlaceId: 920587237,
		DataCenterId: 25853,
		PlaceVersion: 1830,
		ServerClaimedTime: 1795869979325,
		RccVersion: "0.748.0.7481528",
		ChannelName: "",
		PrivateServerOwnerID: 0,
	}

	assert.equal(joinAddress(script), "128.116.44.33")
	assert.equal(joinAddress({ MachineAddress: "10.0.0.1" }), "10.0.0.1")
	assert.equal(joinAddress(null), null)

	assert.deepEqual(parseJoinInfo(script), {
		jobId: JOB,
		placeId: 920587237,
		dataCenterId: 25853,
		placeVersion: 1830,
		startedAt: 1795869979325,
		rccVersion: "0.748.0.7481528",
		channel: "",
		privateServerOwnerId: null,
	})
	assert.equal(parseJoinInfo(undefined), null)
	assert.equal(parseJoinInfo({ GameId: "not an id" })?.jobId, null)
})

test("uptime reads in days, hours and minutes, with seconds when asked", () => {
	const s = 1e3
	assert.equal(formatUptime(30 * s), "<1m")
	assert.equal(formatUptime(30 * s, true), "30s")
	assert.equal(formatUptime(5 * 60 * s + 3 * s, true), "5m 3s")
	assert.equal(formatUptime(2 * 3600 * s + 5 * 60 * s), "2h 5m")
	assert.equal(formatUptime(26 * 3600 * s), "1d 2h 0m")
	assert.equal(formatUptime(-5 * s), "<1m")
})

test("performance is the share of 60 frames a second, low under half", () => {
	assert.deepEqual(performanceOf(60), { percent: 100, low: false })
	assert.deepEqual(performanceOf(75), { percent: 100, low: false })
	assert.deepEqual(performanceOf(24), { percent: 40, low: true })
	assert.equal(performanceOf(undefined), null)
	assert.equal(performanceOf(-1), null)
})

test("join statuses say why a server can't be joined", () => {
	assert.equal(serverBlock(22), "full")
	assert.equal(serverBlock(6), "full")
	assert.equal(serverBlock(5), "ended")
	assert.equal(serverBlock(12, "You need to purchase access to this game"), "paid")
	assert.equal(serverBlock(12, "Cannot join a private instance"), "private")
	assert.equal(serverBlock(12, null), "denied")
	assert.equal(serverBlock(2), null)
	assert.equal(serverBlock(null), null)
})

test("a server without a region says why, and only answered servers carry an address", () => {
	const info = {
		jobId: "job",
		placeId: 1,
		dataCenterId: 2,
		placeVersion: 3,
		startedAt: null,
		rccVersion: null,
		channel: null,
		privateServerOwnerId: null,
	}
	const location = { city: "Paris", country: { name: "France", code: "FR" } }

	const located = { kind: "located", address: "1.2.3.4", location, info } as const
	const unplaced = { kind: "unplaced", address: "5.6.7.8" } as const
	const refused = { kind: "refused", status: 12, message: null } as const

	assert.equal(locationOf(located), location)
	assert.equal(locationOf(unplaced), undefined)
	assert.equal(locationOf(null), undefined)
	assert.equal(joinInfoOf(located), info)
	assert.equal(joinInfoOf(refused), undefined)
	assert.equal(addressOf(unplaced), "5.6.7.8")
	assert.equal(addressOf(refused), undefined)

	assert.equal(unlocatedReason(unplaced), "Unknown server address 5.6.7.8")
	assert.equal(
		unlocatedReason({ kind: "refused", status: 6, message: null }),
		"Unable to fetch server location: Server is full",
	)
	assert.equal(
		unlocatedReason({ kind: "refused", status: 22, message: null }),
		"Unable to fetch server location: Server is full",
	)
	assert.equal(
		unlocatedReason(refused),
		"Unable to fetch server location: You do not have access to this place",
	)
	assert.equal(
		unlocatedReason({ kind: "refused", status: null, message: null }),
		"Unable to fetch server location: Roblox did not answer",
	)
	assert.equal(
		unlocatedReason({ kind: "refused", status: 5, message: null }),
		"Unable to fetch server location: Unknown status 5",
	)
})

test("a join turned away below the max reads as held, not as a wrong count", () => {
	assert.equal(fullBlock(8, 10, true), "held")
	assert.equal(fullBlock(10, 10, true), "full")
	assert.equal(fullBlock(10, 10, false), "full")
	assert.equal(fullBlock(8, 10, false), null)
	assert.equal(fullBlock(0, 0, true), "full")
	assert.equal(fullBlock(0, 0, false), null)
})

test("launch links are read for each kind of join", () => {
	assert.deepEqual(parseLaunch(launchLink(`request=RequestGameJob&placeId=920587237&gameId=${JOB}`)), {
		kind: "server",
		placeId: 920587237,
		jobId: JOB,
	})
	assert.deepEqual(
		parseLaunch(launchLink("request=RequestGame&placeId=920587237&isPlayTogetherGame=false")),
		{
			kind: "game",
			placeId: 920587237,
		},
	)
	assert.deepEqual(
		parseLaunch(launchLink(`request=RequestPrivateGame&placeId=1&accessCode=${CODE}&linkCode=123`)),
		{
			kind: "private",
			placeId: 1,
			accessCode: CODE,
			linkCode: "123",
		},
	)
	assert.deepEqual(parseLaunch(launchLink("request=RequestPrivateGame&placeId=1&accessCode=nope")), {
		kind: "private",
		placeId: 1,
		accessCode: null,
		linkCode: null,
	})
	assert.deepEqual(parseLaunch(launchLink("request=RequestFollowUser&userId=156")), {
		kind: "follow",
		userId: 156,
	})
})

test("anything but playing a game is not a launch", () => {
	assert.equal(parseLaunch(launchLink("request=RequestGame&placeId=1", "edit")), null)
	assert.equal(parseLaunch("roblox-player:1+launchmode:play"), null)
	assert.equal(parseLaunch(launchLink("request=RequestGame")), null)
	assert.equal(parseLaunch(launchLink("request=Other&placeId=1")), null)
	assert.equal(parseLaunch(""), null)
})

test("servers are only looked up when something shown needs it", () => {
	assert.equal(wantsServerLookups({ showServerRegion: "none" }), false)
	assert.equal(wantsServerLookups({ showServerRegion: "ping" }), false)
	assert.equal(wantsServerLookups({ showServerRegion: "region" }), true)
	assert.equal(wantsServerLookups({ serverList: true, serverUptime: true }), true)
	assert.equal(wantsServerLookups({ serverList: false, serverUptime: true }), false)
	assert.equal(wantsServerLookups({ serverList: true, serverUptime: false, serverVersion: false }), false)
})
