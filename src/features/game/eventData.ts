import { dateFormat } from "@/util/date"

export interface GameEvent {
	id: string
	title: string
	subtitle: string
	start: number
	end: number
	thumbnailId: number
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

export const parseEvents = (json: any): GameEvent[] =>
	(Array.isArray(json?.data) ? json.data : []).flatMap((entry: any): GameEvent[] => {
		const id = typeof entry?.id === "string" && /^\d+$/.test(entry.id) ? entry.id : ""
		const start = Date.parse(entry?.eventTime?.startUtc ?? "")
		const end = Date.parse(entry?.eventTime?.endUtc ?? "")

		if (!id || !Number.isFinite(start) || !Number.isFinite(end)) {
			return []
		}

		const thumbnail = Number(
			(Array.isArray(entry.thumbnails) ? entry.thumbnails : []).find((item: any) => item?.mediaId)
				?.mediaId,
		)

		return [
			{
				id,
				title: text(entry.displayTitle) || text(entry.title),
				subtitle: text(entry.displaySubtitle) || text(entry.subtitle),
				start,
				end,
				thumbnailId: Number.isSafeInteger(thumbnail) && thumbnail > 0 ? thumbnail : 0,
			},
		]
	})

/** Newest first; Roblox's list can repeat events across its pages. */
export const pastEvents = (events: readonly GameEvent[], now: number): GameEvent[] => {
	const seen = new Set<string>()

	return events
		.filter((event) => event.end <= now && !seen.has(event.id) && seen.add(event.id))
		.toSorted((a, b) => b.end - a.end)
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
