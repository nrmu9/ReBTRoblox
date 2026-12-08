import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { RobloxPresence } from "@/api/endpoints/presence"
import { BATCH } from "@/api/batches"
import { SECOND } from "@/util/time"
import type { UserId } from "@/api/ids"

// Kept briefly so someone joining a game shows soon. Ask with `fresh` when it must be current.
const PRESENCE_TTL = 30 * SECOND

const idOf = (presence: RobloxPresence) => presence.userId

const fetchedListeners = new Set<(presences: RobloxPresence[]) => void>()

export const presence = {
	...byIdService(
		new Batcher<UserId, RobloxPresence>({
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

	/** Called for fresh answers from Roblox only, not cached ones. */
	onFetched(listener: (presences: RobloxPresence[]) => void): () => void {
		fetchedListeners.add(listener)
		return () => fetchedListeners.delete(listener)
	},
}
