import { asId, isoTime, list, listOf, num, opt, shape, type Read, type Reader } from "@/api/check"
import type { UniverseId } from "@/api/ids"
import { defineEndpoint } from "@/api/endpoint"

const eventId: Reader<string> = (value) => (typeof value === "string" && /^\d+$/.test(value) ? value : null)

const trimmed: Reader<string> = (value) => (typeof value === "string" ? value.trim() : null)

const readEvent = shape({
	id: eventId,
	title: opt(trimmed, ""),
	displayTitle: opt(trimmed, ""),
	subtitle: opt(trimmed, ""),
	displaySubtitle: opt(trimmed, ""),
	eventTime: shape({ startUtc: isoTime, endUtc: isoTime }),
	thumbnails: opt(list(shape({ mediaId: asId })), []),
})

export type RobloxEvent = Read<typeof readEvent>

/** Also reads the lists Roblox's own page asked for. */
export const readEvents = (json: unknown): RobloxEvent[] | null => listOf(json, "data", readEvent)

const readGoing = shape({ counters: shape({ going: num }) })

const EVENTS = "https://apis.roblox.com/virtual-events"

export const events = {
	going: defineEndpoint({
		url: (p: { eventId: string }) => `${EVENTS}/v1/virtual-events/${p.eventId}/rsvps/counters`,
		parse: (json) => readGoing(json)?.counters.going ?? null,
	}),

	upcoming: defineEndpoint({
		url: (p: { universeId: UniverseId; from: Date }) =>
			`${EVENTS}/v1/universes/${p.universeId}/virtual-events`,
		query: (p) => ({ fromUtc: p.from.toISOString() }),
		parse: readEvents,
	}),

	past: defineEndpoint({
		url: (p: { universeId: UniverseId; before: Date; limit: number }) =>
			`${EVENTS}/v2/universes/${p.universeId}/experience-events`,
		query: (p) => ({ endsBefore: p.before.toISOString(), visibility: "public", limit: p.limit }),
		parse: readEvents,
	}),
}
