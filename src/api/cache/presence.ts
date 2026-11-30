import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { RobloxPresence } from "@/api/endpoints/presence"
import { BATCH } from "@/rbx/batches"

// Kept briefly: someone joining a game should show soon. Ask with `fresh` where it must be now.
const PRESENCE_TTL = 30e3

const idOf = (presence: RobloxPresence) => presence.userId

const fetchedListeners = new Set<(presences: RobloxPresence[]) => void>()

/** Where people are: 0 offline, 1 online, 2 in a game, 3 in Studio. */
export const presence = {
	...byIdService(
		new Batcher<number, RobloxPresence>({
			max: BATCH.presence,
			ttl: PRESENCE_TTL,
			key: String,
			load: async (userIds) => {
				const found = await api.presence.ofUsers({ userIds })
				fetchedListeners.forEach((listener) => listener(found))
				return mapBy(found, idOf)
			},
		}),
		idOf,
	),

	/** Told of each answer as it arrives from Roblox, not of kept ones. */
	onFetched(listener: (presences: RobloxPresence[]) => void): () => void {
		fetchedListeners.add(listener)
		return () => fetchedListeners.delete(listener)
	},
}
