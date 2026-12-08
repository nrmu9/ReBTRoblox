import { api, orNull, pages } from "@/api"
import type { ShopOffers } from "@/api/endpoints/store"
import type { UniverseId } from "@/api/ids"

// Shared by the Store tab's features, so each list is asked for once per game.

const perUniverse = <T>(load: (universeId: UniverseId) => Promise<T | null>) => {
	const cache = new Map<UniverseId, Promise<T | null>>()

	return (universeId: UniverseId): Promise<T | null> => {
		let answer = cache.get(universeId)

		if (!answer) {
			answer = load(universeId)
			cache.set(universeId, answer)
			// A failed load is tried again next time.
			void answer.then((value) => value === null && cache.delete(universeId))
		}

		return answer
	}
}

export const loadDevProducts = perUniverse((universeId) => pages(api.store.devProducts, { universeId }))

export const loadGamePasses = perUniverse((universeId) =>
	pages(api.store.passes, { universeId, pageSize: 100 }),
)

// Roblox's own shop asks with a fresh request id each time.
export const loadShopWidget = perUniverse((universeId) =>
	orNull(api.store.shopWidgets({ universeId, requestId: crypto.randomUUID() })),
)

let offers: Promise<ShopOffers | null> | null = null

/** Roblox Shop offers are the account's, not the game's. */
export const loadShopOffers = (): Promise<ShopOffers | null> => (offers ??= orNull(api.store.shopOffers()))
