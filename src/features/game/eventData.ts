import { dateFormat } from "@/util/date"
import { field, isRecord, listOf } from "@/api/check"

export interface GameEvent {
	id: string
	title: string
	subtitle: string
	start: number
	end: number
	thumbnailId: number
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

export const parseEvents = (json: unknown): GameEvent[] =>
	(listOf(json, "data", (entry) => (isRecord(entry) ? entry : null)) ?? []).flatMap(
		(entry): GameEvent[] => {
			const rawId = entry["id"]
			const id = typeof rawId === "string" && /^\d+$/.test(rawId) ? rawId : ""
			const start = Date.parse(String(field(entry, "eventTime", "startUtc") ?? ""))
			const end = Date.parse(String(field(entry, "eventTime", "endUtc") ?? ""))

			if (!id || !Number.isFinite(start) || !Number.isFinite(end)) {
				return []
			}

			const thumbnails = entry["thumbnails"]
			const thumbnail = Number(
				field(
					(Array.isArray(thumbnails) ? thumbnails : []).find((item) => field(item, "mediaId")),
					"mediaId",
				),
			)

			return [
				{
					id,
					title: text(entry["displayTitle"]) || text(entry["title"]),
					subtitle: text(entry["displaySubtitle"]) || text(entry["subtitle"]),
					start,
					end,
					thumbnailId: Number.isSafeInteger(thumbnail) && thumbnail > 0 ? thumbnail : 0,
				},
			]
		},
	)

/** Newest start first, which is the day each card shows. Roblox's list can repeat events across its pages. */
export const pastEvents = (events: readonly GameEvent[], now: number): GameEvent[] => {
	const seen = new Set<string>()

	return events
		.filter((event) => event.end <= now && !seen.has(event.id) && seen.add(event.id))
		.toSorted((a, b) => b.start - a.start)
}

/** "Nov 28", with the year only when it isn't this one. */
export const eventDay = (at: Date, now: number): string =>
	dateFormat(at, at.getFullYear() === new Date(now).getFullYear() ? "MMM D" : "MMM D, YYYY")

/** "Nov 28, 6:00 PM – 6:30 PM". */
export const eventTimeRange = (start: number, end: number, clock: string, now: number): string => {
	const day = (at: Date) => eventDay(at, now)
	const from = new Date(start)
	const to = new Date(end)
	const sameDay = from.toDateString() === to.toDateString()

	return `${day(from)}, ${dateFormat(from, clock)} – ${sameDay ? "" : `${day(to)}, `}${dateFormat(to, clock)}`
}
