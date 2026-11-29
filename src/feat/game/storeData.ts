import { getJson } from "@/core/util"
import { allPages, cursorParam } from "@/rbx/requests"

// Shared by the Store tab's features, so each list is asked for once per game.

const perUniverse = <T>(load: (universeId: number) => Promise<T | null>) => {
	const cache = new Map<number, Promise<T | null>>()

	return (universeId: number): Promise<T | null> => {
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

export const loadDevProducts = perUniverse((universeId) =>
	allPages(
		(cursor) =>
			`https://apis.roblox.com/developer-products/v2/universes/${universeId}/developerproducts?limit=400${cursorParam(cursor)}`,
		{ items: "developerProducts" },
	),
)

export const loadGamePasses = perUniverse((universeId) =>
	allPages(
		(token) =>
			`https://apis.roblox.com/game-passes/v1/universes/${universeId}/game-passes?pageSize=100&passView=Full${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`,
		{ items: "gamePasses", next: "nextPageToken" },
	),
)

// Roblox's own shop asks with a fresh request id each time.
export const loadShopWidget = perUniverse((universeId) =>
	getJson(
		`https://apis.roblox.com/marketplace-widgets/v1/widgets/shop-widgets?universeId=${universeId}&requestId=${crypto.randomUUID()}`,
	),
)

let offers: Promise<unknown> | null = null

/** Roblox Shop offers are the account's, not the game's. */
export const loadShopOffers = (): Promise<unknown> =>
	(offers ??= getJson("https://apis.roblox.com/checkout/v1/offers?featureKeys=ROBLOX_SHOP"))
