import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { GameDetails, PlaceDetails } from "@/api/endpoints/games"
import { BATCH } from "@/rbx/batches"

// Player counts move, so games are kept only briefly; places hardly change.
const GAME_TTL = 60e3
const PLACE_TTL = 5 * 60e3

/** One of Roblox's oldest games, there to keep another from being asked for alone. */
export const GAME_COMPANION = 1818

const gameId = (game: GameDetails) => game.id
const placeId = (place: PlaceDetails) => place.placeId

/** Game details by universe id. */
export const games = byIdService(
	new Batcher<number, GameDetails>({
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

/** Place details by place id; signed out, Roblox answers none. */
export const places = byIdService(
	new Batcher<number, PlaceDetails>({
		max: BATCH.games,
		ttl: PLACE_TTL,
		key: String,
		load: async (placeIds) => mapBy(await api.games.placeDetails({ placeIds }), placeId),
	}),
	placeId,
)
