import { api } from "@/api"
import { inBackground } from "@/api/background"
import { Batcher, type Ask } from "@/api/cache/batcher"
import { BATCH } from "@/api/batches"
import type { BadgeDetails } from "@/api/endpoints/badges"
import type { BundleDetails } from "@/api/endpoints/catalog"
import type { AssetDetails } from "@/api/endpoints/economy"
import type { PassInfo } from "@/api/endpoints/store"
import type { GameThumbnails, ThumbnailSize } from "@/api/endpoints/thumbnails"

// An item page's features each ask for its details; kept a little while, so they share one answer.
const DETAILS_TTL = 10e3
const GAME_SHOTS_TTL = 10 * 60e3

interface ById<V> {
	/** Null when there is none or the request failed; never throws. */
	get(id: number, ask?: Ask): Promise<V | null>
}

/** One request per id; asks for the same id close together share it. */
const byId = <V>(load: (id: number) => Promise<V>): ById<V> => {
	const batcher = new Batcher<number, V>({
		max: 1,
		ttl: DETAILS_TTL,
		key: String,
		load: async (ids) => {
			const id = ids[0] ?? 0
			return new Map([[String(id), await load(id)]])
		},
	})

	return { get: (id, ask) => batcher.get(id, ask) }
}

/** economy's asset details, places included. */
export const assetDetails: ById<AssetDetails> = byId((assetId) => api.economy.assetDetails({ assetId }))

export const badgeDetails: ById<BadgeDetails> = byId((badgeId) => api.badges.details({ badgeId }))

export const bundleDetails: ById<BundleDetails> = byId((bundleId) => api.catalog.bundle({ bundleId }))

/** A pass's product info, read by the background in every world. */
export const passInfo: ById<PassInfo> = byId((passId) => inBackground("store.passInfo", { passId }))

interface ShotsRequest {
	universeId: number
	size: ThumbnailSize
	count: number
}

const shotsBatcher = new Batcher<ShotsRequest, GameThumbnails>({
	max: BATCH.thumbnails,
	ttl: GAME_SHOTS_TTL,
	key: ({ universeId, size, count }) => `${universeId}:${size}:${count}`,
	group: ({ size, count }) => `${size}:${count}`,
	load: async (requests) => {
		const first = requests[0]
		const found = first
			? await api.thumbnails.gameThumbnails({
					universeIds: requests.map((request) => request.universeId),
					size: first.size,
					countPerUniverse: first.count,
				})
			: []

		return new Map(found.map((game) => [`${game.universeId}:${first?.size}:${first?.count}`, game]))
	},
})

/** A game's screenshots; asks made together go in one request. */
export const gameShots = (
	universeId: number,
	size: ThumbnailSize,
	count = 1,
): Promise<GameThumbnails | null> => shotsBatcher.get({ universeId, size, count })
