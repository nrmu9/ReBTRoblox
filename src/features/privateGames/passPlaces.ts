import { field } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import { putRecent, readRecent } from "@/util/recent"

const PASS_PLACES_KEY = "privateGames.passPlaces"
/** Passes remembered at most, newest kept. */
const MAX_PASS_PLACES = 500

export interface PassPlace {
	placeId: number
	universeId: number
	name: string
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const isPassPlace = (value: unknown): value is PassPlace =>
	isId(field(value, "placeId")) && isId(field(value, "universeId"))

const read = () => readRecent(btrLocalStorage.getItem(PASS_PLACES_KEY), isPassPlace)

/** Nothing about a pass says its game, which its page needs for "Use this Pass in". */
export const rememberPassPlaces = (passIds: readonly number[], place: PassPlace): void => {
	const kept = putRecent(
		read(),
		passIds.map((id): [string, PassPlace] => [String(id), place]),
		MAX_PASS_PLACES,
	)

	btrLocalStorage.setItem(PASS_PLACES_KEY, kept)
}

/** Only known if its private game page was opened on this browser. */
export const passPlace = (passId: number): PassPlace | null => {
	const entry = read().get(String(passId))
	const name = field(entry, "name")
	return entry
		? { placeId: entry.placeId, universeId: entry.universeId, name: typeof name === "string" ? name : "" }
		: null
}
