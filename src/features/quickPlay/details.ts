import type { PlaceId } from "@/api/ids"
import { places } from "@/api/cache"
import { isId, isInt, isRecord } from "@/platform/pageInput"

// Requested on hover. Tiles hovered close together share a request.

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

export const parsePlaceDetails = (json: unknown): Map<number, PlaceInfo> => {
	const places = new Map<number, PlaceInfo>()

	for (const item of Array.isArray(json) ? json : []) {
		if (!isRecord(item)) {
			continue
		}

		const { placeId, universeId, universeRootPlaceId, name, isPlayable, reasonProhibited, price } = item

		if (!isId(placeId) || !isId(universeId)) {
			continue
		}

		const cost = isInt(price) && price > 0 ? price : 0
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

export const getPlaceInfo = async (placeId: PlaceId): Promise<PlaceInfo | null> => {
	const place = await places.get(placeId)
	return place && (parsePlaceDetails([place]).get(placeId) ?? null)
}
