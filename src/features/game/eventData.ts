import { dateFormat } from "@/util/date"
import type { RobloxEvent } from "@/api/endpoints/events"

export interface GameEvent {
	id: string
	title: string
	subtitle: string
	start: number
	end: number
	thumbnailId: number
}

export const parseEvents = (events: readonly RobloxEvent[] | null): GameEvent[] =>
	(events ?? []).map((event) => ({
		id: event.id,
		title: event.displayTitle || event.title,
		subtitle: event.displaySubtitle || event.subtitle,
		start: event.eventTime.startUtc,
		end: event.eventTime.endUtc,
		thumbnailId: event.thumbnails[0]?.mediaId ?? 0,
	}))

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
