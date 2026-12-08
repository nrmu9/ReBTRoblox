import { test } from "node:test"
import assert from "node:assert/strict"
import { eventDay, eventTimeRange, parseEvents as fromEvents, pastEvents } from "@/features/game/eventData"
import { readEvents } from "@/api/endpoints/events"

const parseEvents = (json: unknown) => fromEvents(readEvents(json))
import { statDateText, statDateTitle } from "@/features/game/statDates"

const event = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({
	id,
	title: `Event ${id}`,
	eventTime: { startUtc: start, endUtc: end },
	...extra,
})

test("events are read from Roblox's answer, preferring the display texts", () => {
	const parsed = parseEvents({
		data: [
			event("11", "2026-11-28T17:00:00Z", "2026-11-28T17:30:00Z", {
				displayTitle: "Shown title",
				subtitle: "Sub",
				thumbnails: [{ mediaId: 80699374020351, rank: 0 }],
			}),
			event("12", "bad", "2026-11-28T17:30:00Z"),
			{ id: 13, title: "Numeric id" },
		],
	})

	assert.deepEqual(parsed, [
		{
			id: "11",
			title: "Shown title",
			subtitle: "Sub",
			start: Date.parse("2026-11-28T17:00:00Z"),
			end: Date.parse("2026-11-28T17:30:00Z"),
			thumbnailId: 80699374020351,
		},
	])
	assert.deepEqual(parseEvents(null), [])
})

test("past events are the ended ones, by newest start, without repeats", () => {
	const now = Date.parse("2026-11-29T00:00:00Z")
	const events = parseEvents({
		data: [
			event("1", "2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z"),
			event("4", "2026-11-19T00:00:00Z", "2026-11-25T00:00:00Z"),
			event("2", "2026-11-20T00:00:00Z", "2026-11-21T00:00:00Z"),
			event("2", "2026-11-20T00:00:00Z", "2026-11-21T00:00:00Z"),
			event("3", "2026-11-28T00:00:00Z", "2026-12-01T00:00:00Z"),
		],
	})

	assert.deepEqual(
		pastEvents(events, now).map((item) => item.id),
		["2", "4", "1"],
	)
})

test("event times leave out this year and repeat the day only when it changes", () => {
	const now = new Date(2026, 10, 29).getTime()
	const at = (month: number, day: number, hour: number, minute = 0, year = 2026) =>
		new Date(year, month, day, hour, minute).getTime()

	assert.equal(eventTimeRange(at(10, 28, 18), at(10, 28, 18, 30), "HH:mm", now), "Nov 28, 18:00 – 18:30")
	assert.equal(
		eventTimeRange(at(10, 20, 17, 5), at(10, 27, 16, 45), "h:mm A", now),
		"Nov 20, 5:05 PM – Nov 27, 4:45 PM",
	)
	assert.equal(
		eventTimeRange(at(11, 25, 16, 0, 2025), at(0, 1, 6), "HH:mm", now),
		"Dec 25, 2025, 16:00 – Jan 1, 06:00",
	)
	assert.equal(eventDay(new Date(2025, 9, 31), now), "Oct 31, 2025")
})

test("stat dates show the day with the time apart, and the full date on hover", () => {
	const date = new Date(2021, 2, 14, 3, 20, 27)

	assert.deepEqual(statDateText(date, "h:mm A"), { day: "Mar 14, 2021", time: "3:20 AM" })
	assert.deepEqual(statDateText(date, "HH:mm"), { day: "Mar 14, 2021", time: "03:20" })
	assert.ok(
		/^Sunday, March 14, 2021, 03:20:27 \(.+\), 5 years ago$/.test(
			statDateTitle(date, "HH:mm:ss", new Date(2026, 10, 29).getTime()),
		),
	)
})
