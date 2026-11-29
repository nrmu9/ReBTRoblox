import { getJson } from "@/core/util"
import { allPages, cursorParam } from "@/rbx/requests"

// Hidden experiences: the ones a community or person made that aren't public.
// Roblox lists a community's games with every access level or only the public
// ones, so the hidden ones are what the first list has and the second
// doesn't. A person's list has no such filter, so their created places, which
// their inventory shows when it is visible, stand in for the full list.

/** A hidden experience as its list names it, for when Roblox won't say more about it. */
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

/** The games in `all` that aren't in `publicIds`, in order, each once. */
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

/** A game from a list, or null if it lacks an id. */
const gameOf = (universeId: unknown, rootPlaceId: unknown, name: unknown): HiddenGame | null =>
	isId(universeId) && isId(rootPlaceId)
		? { universeId, rootPlaceId, name: typeof name === "string" ? name : "" }
		: null

const present = <T>(items: (T | null)[]): T[] => items.filter((item): item is T => item !== null)

// Lists already read on this page, so coming back to a community's About
// tab, or one profile drawing twice, asks again for nothing.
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

/** A community's hidden experiences, or null if a list could not be read. */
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

/**
 * Someone's hidden experiences: none when their inventory is private, as
 * their created places can't be read then, or null if a list could not be read.
 */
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

		// A created place can be any place of its experience, not only the
		// first; the details asked for later put the experience's own in.
		return created && shown
			? withoutPublic(
					present(created.map((place) => gameOf(place?.universeId, place?.placeId, place?.name))),
					shown.map((game) => Number(game?.id)),
				)
			: null
	})
