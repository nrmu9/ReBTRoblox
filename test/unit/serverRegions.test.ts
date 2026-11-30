import { test } from "node:test"
import assert from "node:assert/strict"
import type { ServerLocation } from "@/platform/messages"
import {
	groupRegions,
	matchesPick,
	pickName,
	pickOf,
	placeOf,
	shortPick,
	uniquePlaces,
	type RegionPlace,
} from "@/features/servers/regions"
import { uptimeOrder, uptimePasses, versionPasses } from "@/features/servers/filterRules"
import { locateAddress, robloxDataCenters } from "@/features/servers/locations"

const location = (city: string, country: string, code: string, state?: string): ServerLocation =>
	({
		city,
		country: { name: country, code },
		region: state ? { name: state, code: state } : undefined,
	}) as ServerLocation

const FRANKFURT = location("Frankfurt", "Germany", "DE", "HE")
const BERLIN_AWS = location("Berlin", "Germany (AWS)", "DE")
const LOS_ANGELES = location("Los Angeles", "United States", "US", "CA")
const LOS_ANGELES_AWS = location("Los Angeles", "United States (AWS)", "US")
const SYDNEY = location("Sydney", "Australia", "AU", "NSW")

const places = (...locations: ServerLocation[]) => locations.map((entry) => placeOf(entry)!)

test("an AWS data center counts as its country, and only US places keep a state", () => {
	assert.deepEqual(placeOf(BERLIN_AWS), { code: "DE", country: "Germany", city: "Berlin", state: null })
	assert.equal(placeOf(LOS_ANGELES)?.state, "CA")
	assert.equal(placeOf(FRANKFURT)?.state, null)
	assert.equal(placeOf(null), null)
})

test("a country pick takes any of its cities, a city pick only that city", () => {
	assert.equal(matchesPick(FRANKFURT, "DE"), true)
	assert.equal(matchesPick(BERLIN_AWS, "DE"), true)
	assert.equal(matchesPick(BERLIN_AWS, "DE/Frankfurt"), false)
	assert.equal(matchesPick(LOS_ANGELES_AWS, "US/Los Angeles"), true)
	assert.equal(matchesPick(SYDNEY, "DE"), false)
	assert.equal(matchesPick(FRANKFURT, ""), false)
	assert.equal(matchesPick(undefined, "DE"), false)
})

test("picks read as a country, a US city with its state, or a city with its country", () => {
	const known = places(FRANKFURT, BERLIN_AWS, LOS_ANGELES)

	assert.equal(pickName("DE", known), "Germany")
	assert.equal(pickName("US/Los Angeles", known), "Los Angeles, CA")
	assert.equal(pickName("DE/Berlin", known), "Berlin, Germany")
	assert.equal(pickName("ZA", known), "ZA")
	assert.equal(pickOf(placeOf(FRANKFURT)!, true), "DE/Frankfurt")
	assert.equal(shortPick("US/Los Angeles"), "US")
})

test("a city found at Roblox and at AWS is listed once, keeping its state", () => {
	const unique = uniquePlaces(places(LOS_ANGELES_AWS, LOS_ANGELES))
	assert.equal(unique.length, 1)
	assert.equal(unique[0]!.state, "CA")
})

test("regions group by continent in a fixed order, then by name", () => {
	const unknown: RegionPlace = { code: "XX", country: "Nowhere", city: "Somewhere", state: null }
	const groups = groupRegions([...places(SYDNEY, BERLIN_AWS, LOS_ANGELES, FRANKFURT), unknown])

	assert.deepEqual(
		groups.map((group) => group.name),
		["North America", "Europe", "Oceania", "Other"],
	)
	assert.deepEqual(
		groups[1]!.countries[0]!.cities.map((place) => place.city),
		["Berlin", "Frankfurt"],
	)
})

const HOUR = 60 * 60e3

test("uptime ranges hide servers whose start isn't known", () => {
	const now = 100 * HOUR

	assert.equal(uptimePasses(now - 0.5 * HOUR, now, "under1h"), true)
	assert.equal(uptimePasses(now - 2 * HOUR, now, "under1h"), false)
	assert.equal(uptimePasses(now - 7 * HOUR, now, "over6h"), true)
	assert.equal(uptimePasses(now - 7 * HOUR, now, "over1d"), false)
	assert.equal(uptimePasses(null, now, "under1h"), false)
	assert.equal(uptimePasses(undefined, now, "over6h"), false)
	assert.equal(uptimePasses(null, now, ""), true)
	assert.equal(uptimePasses(null, now, "oldest"), true)
	assert.equal(uptimePasses(now - 2 * HOUR, now, "newest"), true)
})

test("version filters keep the latest or one version, and hide servers not looked up", () => {
	assert.equal(versionPasses(12, "latest", 12), true)
	assert.equal(versionPasses(11, "latest", 12), false)
	assert.equal(versionPasses(11, "11", 12), true)
	assert.equal(versionPasses(null, "latest", 12), false)
	assert.equal(versionPasses(null, "", 12), true)
	assert.equal(versionPasses(11, "", 12), true)
})

test("newest and oldest sort known starts and put unknown ones last", () => {
	assert.deepEqual(uptimeOrder([30, null, 10, 20], "newest"), [1, 4, 3, 2])
	assert.deepEqual(uptimeOrder([30, null, 10, 20], "oldest"), [3, 4, 1, 2])
	assert.deepEqual(uptimeOrder([30, null], ""), [0, 0])
})

test("server addresses are placed in Roblox's and AWS's data centers", () => {
	assert.equal(locateAddress("128.116.1.10")?.city, "Los Angeles")
	assert.equal(locateAddress("44.192.0.1")?.country.name, "United States (AWS)")
	assert.equal(locateAddress("10.0.0.1"), null)
	assert.equal(locateAddress("not an address"), null)
	// Roblox opens ranges before the tables have them; these stay unplaced rather than guessed.
	assert.equal(locateAddress("128.116.2.33"), null)
	assert.ok(robloxDataCenters().some((place) => place.city === "Tokyo"))
})
