import { btrLocalStorage } from "@/platform/localStorage"
import { putRecent } from "@/util/recent"

const PASS_PLACES_KEY = "privateGames.passPlaces"
const MAX_PASS_PLACES = 500

export interface PassPlace {
	placeId: number
	universeId: number
	name: string
}

const read = () => new Map(btrLocalStorage.getItem(PASS_PLACES_KEY))

// Pass info doesn't include its game, which "Use this Pass in" needs.
export const rememberPassPlaces = (passIds: readonly number[], place: PassPlace): void => {
	const kept = putRecent(
		read(),
		passIds.map((id): [string, PassPlace] => [String(id), place]),
		MAX_PASS_PLACES,
	)

	btrLocalStorage.setItem(PASS_PLACES_KEY, kept)
}

export const passPlace = (passId: number): PassPlace | null => read().get(String(passId)) ?? null
