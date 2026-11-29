import { getJson } from "@/core/util"
import { allPages, cursorParam } from "@/rbx/requests"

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

// Lists already read on this page, so coming back to a tab asks again for nothing.
const known = new Map<string, Promise<HiddenGame[] | null>>()

const remembered = (key: string, read: () => Promise<HiddenGame[] | null>) => {
	let list = known.get(key)

	if (!list) {
		list = read()
		known.set(key, list)
		// A failed read is tried again next time.
		void list.then((games) => games === null && known.delete(key))
	}

	return list
}

interface ListedGame {
	id?: unknown
	name?: unknown
	rootPlace?: { id?: unknown } | null
}

export const groupHiddenGames = (groupId: number): Promise<HiddenGame[] | null> =>
	remembered(`group:${groupId}`, async () => {
		const list = (access: number) =>
			allPages<ListedGame>(
				(cursor) =>
					`https://games.roblox.com/v2/groups/${groupId}/gamesV2?accessFilter=${access}&limit=100&sortOrder=Desc${cursorParam(cursor)}`,
				{ maxPages: MOST_PAGES },
			)

		const [all, shown] = await Promise.all([list(ACCESS.all), list(ACCESS.public)])

		return all && shown
			? withoutPublic(
					present(all.map((game) => gameOf(game?.id, game?.rootPlace?.id, game?.name))),
					shown.map((game) => Number(game?.id)),
				)
			: null
	})

/** None when their inventory is private, as their created places can't be read then. */
export const userHiddenGames = (userId: number): Promise<HiddenGame[] | null> =>
	remembered(`user:${userId}`, async () => {
		const access = await getJson<{ canView?: unknown }>(
			`https://inventory.roblox.com/v1/users/${userId}/can-view-inventory`,
		)

		if (!access) {
			return null
		}

		if (access.canView !== true) {
			return []
		}

		const [created, shown] = await Promise.all([
			allPages<{ universeId?: unknown; placeId?: unknown; name?: unknown }>(
				(cursor) =>
					`https://inventory.roblox.com/v1/users/${userId}/places/inventory?placesTab=Created&itemsPerPage=100${cursorParam(cursor)}`,
				{ maxPages: MOST_PAGES },
			),
			// This list goes up to 50 a page.
			allPages<ListedGame>(
				(cursor) =>
					`https://games.roblox.com/v2/users/${userId}/games?accessFilter=${ACCESS.public}&limit=50&sortOrder=Desc${cursorParam(cursor)}`,
				{ maxPages: MOST_PAGES },
			),
		])

		// A created place can be any place of its experience; the details put the root in.
		return created && shown
			? withoutPublic(
					present(created.map((place) => gameOf(place?.universeId, place?.placeId, place?.name))),
					shown.map((game) => Number(game?.id)),
				)
			: null
	})
