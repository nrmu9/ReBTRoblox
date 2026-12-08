import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { GameDetails, PlaceDetails } from "@/api/endpoints/games"
import { BATCH } from "@/api/batches"
import { type PlaceId, toUniverseId, type UniverseId } from "@/api/ids"
import { MINUTE } from "@/util/time"

// Player counts change often. Places hardly change.
const GAME_TTL = MINUTE
const PLACE_TTL = 5 * MINUTE

/** An old Roblox game sent with a lone universe id so it is never asked for alone. */
export const GAME_COMPANION = toUniverseId(1818)

const gameId = (game: GameDetails) => game.id
const placeIdOf = (place: PlaceDetails) => place.placeId

export const games = byIdService(
	new Batcher<UniverseId, GameDetails>({
		max: BATCH.games,
		ttl: GAME_TTL,
		key: String,
		load: async (ids) => {
			// Asked for alone, a game can come back blank ("[TITLE UNAVAILABLE]", id 0).
			const universeIds = ids.length === 1 && ids[0] !== GAME_COMPANION ? [...ids, GAME_COMPANION] : ids
			return mapBy(await api.games.details({ universeIds }), gameId)
		},
	}),
	gameId,
)

/** Roblox answers none while signed out. */
export const places = byIdService(
	new Batcher<PlaceId, PlaceDetails>({
		max: BATCH.games,
		ttl: PLACE_TTL,
		key: String,
		load: async (placeIds) => mapBy(await api.games.placeDetails({ placeIds }), placeIdOf),
	}),
	placeIdOf,
)
