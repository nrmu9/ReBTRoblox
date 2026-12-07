import { api, pages } from "@/api"
import { canViewInventory } from "@/features/profile/userData"
import { field } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import type { AccessFilter } from "@/api/endpoints/games"

// Hidden ones are the all-access list minus the public one; a person's has no such filter.

/** As its list names it, for when Roblox won't say more about it. */
export interface HiddenGame {
	universeId: number
	rootPlaceId: number
	name: string
}

/** Roblox's access filters for a game list. */
const ACCESS = { all: 1, public: 2 } as const

/** Pages of a list read at most, so a creator with thousands of places stays a few requests. */
const MOST_PAGES = 20

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

export const withoutPublic = (all: readonly HiddenGame[], publicIds: readonly number[]): HiddenGame[] => {
	const skip = new Set(publicIds)

	return all.filter((game) => {
		if (!isId(game.universeId) || skip.has(game.universeId)) {
			return false
		}

		skip.add(game.universeId)
		return true
	})
}

const gameOf = (universeId: unknown, rootPlaceId: unknown, name: unknown): HiddenGame | null =>
	isId(universeId) && isId(rootPlaceId)
		? { universeId, rootPlaceId, name: typeof name === "string" ? name : "" }
		: null

const present = <T>(items: (T | null)[]): T[] => items.filter((item): item is T => item !== null)

const KEPT_FOR = 10 * 60e3
const storageKey = (key: string) => `hiddenGames:${key}`

const known = new Map<string, Promise<HiddenGame[] | null>>()

const isGameList = (value: unknown): value is HiddenGame[] =>
	Array.isArray(value) && value.every((game) => isId(field(game, "universeId")))

/** A list read in the last few minutes, without asking. */
const stored = (key: string): HiddenGame[] | undefined => {
	const list = btrLocalStorage.getItem(storageKey(key))
	return isGameList(list) ? list : undefined
}

const remembered = (key: string, read: () => Promise<HiddenGame[] | null>) => {
	let list = known.get(key)

	if (!list) {
		const kept = stored(key)
		list = kept ? Promise.resolve(kept) : read()
		known.set(key, list)

		void list.then((games) => {
			if (games === null) {
				known.delete(key)
			} else if (!kept) {
				btrLocalStorage.setItem(storageKey(key), games, { expires: Date.now() + KEPT_FOR })
			}
		})
	}

	return list
}

export const storedUserHiddenGames = (userId: number): HiddenGame[] | undefined => stored(`user:${userId}`)

const rootPlaceOf = (game: Record<string, unknown>): unknown => field(game, "rootPlace", "id")

export const groupHiddenGames = (groupId: number, signal: AbortSignal): Promise<HiddenGame[] | null> =>
	remembered(`group:${groupId}`, async () => {
		const list = (accessFilter: AccessFilter) =>
			pages(api.games.ofGroup, { groupId, accessFilter, limit: 100 }, { maxPages: MOST_PAGES, signal })

		const [all, shown] = await Promise.all([list(ACCESS.all), list(ACCESS.public)])

		return all && shown
			? withoutPublic(
					present(all.map((game) => gameOf(game.id, rootPlaceOf(game), game["name"]))),
					shown.map((game) => game.id),
				)
			: null
	})

/** None when their inventory is private, as their created places can't be read then. */
export const userHiddenGames = (userId: number, signal: AbortSignal): Promise<HiddenGame[] | null> =>
	remembered(`user:${userId}`, async () => {
		const canView = await canViewInventory(userId)

		if (canView === null) {
			return null
		}

		if (!canView) {
			return []
		}

		const [created, shown] = await Promise.all([
			pages(api.inventory.createdPlaces, { userId }, { maxPages: MOST_PAGES, signal }),
			// This list goes up to 50 a page.
			pages(
				api.games.ofUser,
				{ userId, accessFilter: ACCESS.public, limit: 50, sortOrder: "Desc" },
				{ maxPages: MOST_PAGES, signal },
			),
		])

		// A created place can be any place of its experience; the details put the root in.
		return created && shown
			? withoutPublic(
					present(
						created.map((place) => gameOf(place["universeId"], place.placeId, place["name"])),
					),
					shown.map((game) => game.id),
				)
			: null
	})
