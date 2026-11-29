import { isId } from "@/core/pageInput"
import { getJson } from "@/core/util"
import { BATCH, chunks } from "@/rbx/requests"

// Asked for only once a tile is hovered, a few at a time, and kept for the page's life.

export type PlayState = "play" | "buy" | "blocked"

export interface PlaceInfo {
	placeId: number
	universeId: number
	rootPlaceId: number
	name: string
	state: PlayState
	/** Robux, for paid access games. */
	price: number
	/** Roblox's reason when it can't be played, such as "GameUnapproved". */
	reason: string
}

const PURCHASE_REQUIRED = "PurchaseRequired"

/** Tiles hovered this close together go in one request. */
const GATHER_MS = 40

export const parsePlaceDetails = (json: unknown): Map<number, PlaceInfo> => {
	const places = new Map<number, PlaceInfo>()

	for (const item of Array.isArray(json) ? json : []) {
		const { placeId, universeId, universeRootPlaceId, name, isPlayable, reasonProhibited, price } =
			item ?? {}

		if (!isId(placeId) || !isId(universeId)) {
			continue
		}

		const cost = Number.isSafeInteger(price) && price > 0 ? price : 0
		const reason = typeof reasonProhibited === "string" ? reasonProhibited : ""

		places.set(placeId, {
			placeId,
			universeId,
			rootPlaceId: isId(universeRootPlaceId) ? universeRootPlaceId : placeId,
			name: typeof name === "string" ? name : "",
			state: isPlayable === true ? "play" : reason === PURCHASE_REQUIRED && cost ? "buy" : "blocked",
			price: cost,
			reason: isPlayable === true ? "" : reason,
		})
	}

	return places
}

const known = new Map<number, Promise<PlaceInfo | null>>()
const waiting = new Map<number, (info: PlaceInfo | null) => void>()
let timer: ReturnType<typeof setTimeout> | null = null

const flush = () => {
	timer = null
	const batch = new Map(waiting)
	waiting.clear()

	for (const ids of chunks([...batch.keys()], BATCH.games)) {
		void getJson(
			`https://games.roblox.com/v1/games/multiget-place-details?${ids.map((id) => `placeIds=${id}`).join("&")}`,
		).then((json) => {
			const places = parsePlaceDetails(json)

			for (const id of ids) {
				const info = places.get(id) ?? null

				// A failed answer is asked again on the next hover.
				if (!json) {
					known.delete(id)
				}

				batch.get(id)?.(info)
			}
		})
	}
}

export const getPlaceInfo = (placeId: number): Promise<PlaceInfo | null> => {
	let info = known.get(placeId)

	if (!info) {
		info = new Promise((resolve) => waiting.set(placeId, resolve))
		known.set(placeId, info)
		timer ??= setTimeout(flush, GATHER_MS)
	}

	return info
}
