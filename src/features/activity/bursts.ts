import type { ActivityEvent } from "@/features/activity/store"

export const BURST_GAP = 15 * 60e3
export const BURST_MIN = 4

export type LogItem<T> = { burst: false; event: T } | { burst: true; events: T[] }

export const itemEvents = <T>(item: LogItem<T>): T[] => (item.burst ? item.events : [item.event])

const BURST_FIELDS = new Set([
	"badge",
	"favoriteAdded",
	"favoriteRemoved",
	"groupJoined",
	"groupLeft",
	"avatar",
])

const PEOPLE_KINDS = new Set<string>([
	"friendAdded",
	"friendRemoved",
	"followerAdded",
	"followerRemoved",
	"followingAdded",
	"followingRemoved",
	"requestReceived",
	"requestSent",
	"requestDeclined",
])

/** Null for events that always stand alone. */
export const burstKey = (event: ActivityEvent): string | null =>
	PEOPLE_KINDS.has(event.kind)
		? `${event.userId}:${event.kind}`
		: event.kind === "profileChanged" && event.field && BURST_FIELDS.has(event.field)
			? `${event.userId}:${event.field}`
			: null

interface BurstOptions<T> {
	keyOf: (event: T) => string | null
	dayOf: (at: number) => number
	gap?: number
	min?: number
}

const joins = <T extends { at: number }>(a: T, b: T, options: BurstOptions<T>) => {
	const key = options.keyOf(a)
	return (
		key !== null &&
		key === options.keyOf(b) &&
		Math.abs(a.at - b.at) <= (options.gap ?? BURST_GAP) &&
		options.dayOf(a.at) === options.dayOf(b.at)
	)
}

/** `events` sorted by time, either way; long enough runs become one burst. */
export const groupBursts = <T extends { at: number }>(
	events: T[],
	options: BurstOptions<T>,
): LogItem<T>[] => {
	const items: LogItem<T>[] = []
	const min = options.min ?? BURST_MIN
	let start = 0

	for (let i = 1; i <= events.length; i++) {
		if (i < events.length && joins(events[i - 1], events[i], options)) {
			continue
		}

		const run = events.slice(start, i)

		if (run.length >= min) {
			items.push({ burst: true, events: run })
		} else {
			items.push(...run.map((event) => ({ burst: false as const, event })))
		}

		start = i
	}

	return items
}

/** Where the last run starts, which events still to come could join. */
export const openTail = <T extends { at: number }>(events: T[], options: BurstOptions<T>): number => {
	let start = events.length - 1

	while (start > 0 && joins(events[start - 1], events[start], options)) {
		start--
	}

	return Math.max(start, 0)
}
