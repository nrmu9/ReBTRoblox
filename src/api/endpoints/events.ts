import { field, recordWithLists } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const EVENTS = "https://apis.roblox.com/virtual-events"

export const events = {
	/** How many are going. */
	going: defineEndpoint({
		url: (p: { eventId: string }) => `${EVENTS}/v1/virtual-events/${p.eventId}/rsvps/counters`,
		parse: (json) => {
			const going = field(json, "counters", "going")
			return typeof going === "number" ? going : null
		},
	}),

	/** A game's events from a time on, each kept as Roblox sent it under `data`. */
	upcoming: defineEndpoint({
		url: (p: { universeId: number; from: Date }) =>
			`${EVENTS}/v1/universes/${p.universeId}/virtual-events`,
		query: (p) => ({ fromUtc: p.from.toISOString() }),
		parse: (json) => recordWithLists(json, "data"),
	}),

	/** A game's public events that ended before a time, under `data`. */
	past: defineEndpoint({
		url: (p: { universeId: number; before: Date; limit: number }) =>
			`${EVENTS}/v2/universes/${p.universeId}/experience-events`,
		query: (p) => ({ endsBefore: p.before.toISOString(), visibility: "public", limit: p.limit }),
		parse: (json) => recordWithLists(json, "data"),
	}),
}
