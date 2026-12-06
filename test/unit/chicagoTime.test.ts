import { test } from "node:test"
import assert from "node:assert/strict"
import { readChicagoTime } from "@/util/date"

const LATER = Date.parse("2027-01-01T00:00:00Z")

test("A request's sentAt is Chicago's clock: the page cursor's real time is 6 hours on in winter", () => {
	// From a real requests page: its cursor named 639321187530950000 ticks for the request sent at 19:52:33.095.
	assert.equal(readChicagoTime("2026-12-05T19:52:33.095Z", LATER), Date.parse("2026-12-06T01:52:33.095Z"))
})

test("Summer's Chicago clock is 5 hours behind", () => {
	assert.equal(readChicagoTime("2026-07-01T12:00:00Z", LATER), Date.parse("2026-07-01T17:00:00Z"))
})

test("Either side of the spring clock change reads with its own offset", () => {
	assert.equal(readChicagoTime("2026-03-08T01:30:00Z", LATER), Date.parse("2026-03-08T07:30:00Z"))
	assert.equal(readChicagoTime("2026-03-08T03:30:00Z", LATER), Date.parse("2026-03-08T08:30:00Z"))
})

test("Roblox's year 1 placeholder and anything unreadable is no time", () => {
	assert.equal(readChicagoTime("0001-01-01T05:51:00Z", LATER), null)
	assert.equal(readChicagoTime("nonsense", LATER), null)
	assert.equal(readChicagoTime(undefined, LATER), null)
	assert.equal(readChicagoTime(1796521953095, LATER), null)
})

test("A time that would land in the future is taken as real UTC", () => {
	const now = Date.parse("2026-12-06T02:01:00Z")
	assert.equal(readChicagoTime("2026-12-06T02:00:00Z", now), Date.parse("2026-12-06T02:00:00Z"))
})
