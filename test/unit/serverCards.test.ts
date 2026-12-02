import { test } from "node:test"
import assert from "node:assert/strict"
import type { ServerLocation } from "@/platform/messages"
import { placeName, placeTitle, playerFill, versionTag, widenRange } from "@/features/servers/cardInfo"
import { FLAG_CODES, flagParts } from "@/features/servers/flags"

test("versions are only tagged once the page has seen more than one", () => {
	assert.equal(versionTag(1830, { newest: 1830, oldest: 1830 }), null)
	assert.equal(versionTag(1830, { newest: 0, oldest: 0 }), null)

	const range = { newest: 1830, oldest: 1800 }
	assert.equal(versionTag(1830, range), "Newest")
	assert.equal(versionTag(1800, range), "Oldest")
	assert.equal(versionTag(1815, range), null)
})

test("the version range widens from empty", () => {
	let range = { newest: 0, oldest: 0 }
	range = widenRange(range, 1815)
	assert.deepEqual(range, { newest: 1815, oldest: 1815 })
	range = widenRange(range, 1830)
	range = widenRange(range, 1800)
	assert.deepEqual(range, { newest: 1830, oldest: 1800 })
})

test("player fill and when a server reads as nearly full", () => {
	assert.deepEqual(playerFill(23, 35), { percent: 66, level: "open" })
	assert.deepEqual(playerFill(32, 35), { percent: 91, level: "busy" })
	assert.deepEqual(playerFill(35, 35), { percent: 100, level: "full" })
	assert.deepEqual(playerFill(40, 35), { percent: 100, level: "full" })
	assert.deepEqual(playerFill(0, 50), { percent: 0, level: "open" })
	assert.deepEqual(playerFill(5, 6), { percent: 83, level: "busy" })
	assert.deepEqual(playerFill(45, 50), { percent: 90, level: "busy" })
	assert.deepEqual(playerFill(44, 50), { percent: 88, level: "open" })
	assert.equal(playerFill(3, 0), null)
	assert.equal(playerFill(undefined, 10), null)
	assert.equal(playerFill(Number.NaN, 10), null)
})

const location = (city: string, country: string, code: string, state?: [string, string]) =>
	({
		city,
		country: { name: country, code },
		region: state ? { name: state[0], code: state[1] } : { name: "", code: "" },
	}) as ServerLocation

test("place names stay short, with US states", () => {
	const ashburn = location("Ashburn", "United States", "US", ["Virginia", "VA"])
	const lenexa = location("Lenexa", "United States (AWS)", "US", ["Kansas", "KS"])
	const london = location("London", "United Kingdom", "GB", ["England", "EN"])
	const tokyo = location("Tokyo", "Japan (AWS)", "JP")

	assert.equal(placeName(ashburn, false), "Ashburn, VA")
	assert.equal(placeName(lenexa, false), "Lenexa, KS")
	assert.equal(placeName(london, false), "London")
	assert.equal(placeName(tokyo, true), "Japan")
	assert.equal(placeName(ashburn, true), "United States")

	assert.equal(placeTitle(ashburn), "Ashburn, Virginia, United States")
	assert.equal(placeTitle(tokyo), "Tokyo, Japan")
})

test("every country with a flag draws something, others fall back", () => {
	for (const code of FLAG_CODES) {
		const parts = flagParts(code) ?? []
		assert.ok(parts.length, code)

		for (const [paint, d] of parts) {
			assert.ok(/^#[0-9a-f]{3,6}$/i.test(paint), code)
			assert.ok(/^M[\d. -]/.test(d), code)
			assert.ok(!/NaN|undefined/.test(d), code)
		}
	}

	assert.equal(flagParts("XX"), null)
	assert.equal(flagParts("toString"), null)
	assert.equal(flagParts(""), null)
	assert.equal(flagParts(undefined), null)
})
