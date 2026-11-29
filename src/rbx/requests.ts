import { getJson } from "@/core/util"

// Requests to Roblox that several features make, made one way: asking about
// many ids a batch at a time, reading every page of a list, and the users and
// presence lookups. Each answers null or nothing for a request that fails,
// rather than throwing.

/** How many ids Roblox answers about in one request, by API. */
export const BATCH = {
	/** users.roblox.com/v1/users, and user profiles. */
	users: 100,
	presence: 50,
	thumbnails: 100,
	/** games.roblox.com/v1/games and its votes. */
	games: 50,
	groups: 50,
	/** catalog.roblox.com/v1/catalog/items/details. */
	catalogItems: 100,
} as const

const USERS = "https://users.roblox.com/v1/users"
const PRESENCE = "https://presence.roblox.com/v1/presence/users"

/** `items` in groups of at most `size`, in order. */
export const chunks = <T>(items: readonly T[], size: number): T[][] => {
	const groups: T[][] = []

	for (let i = 0; i < items.length; i += size) {
		groups.push(items.slice(i, i + size))
	}

	return groups
}

/**
 * Asks about `ids` a batch at a time, one batch after another so a long list
 * never means many requests at once, and gathers what every batch answered.
 * A batch that fails adds nothing.
 */
export const inBatches = async <T, R>(
	ids: readonly T[],
	size: number,
	ask: (batch: T[]) => Promise<readonly R[] | null | undefined>,
): Promise<R[]> => {
	const results: R[] = []

	for (const batch of chunks(ids, size)) {
		results.push(...((await ask(batch)) ?? []))
	}

	return results
}

/** A JSON POST with the user's cookies: its answer, or null if it failed in any way. */
export const postJson = <T = any>(url: string, body: unknown): Promise<T | null> =>
	fetch(url, {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	})
		.then((res) => (res.ok ? (res.json() as Promise<T>) : null))
		.catch(() => null)

/** The cursor part of a paged list's address, for every page but the first. */
export const cursorParam = (cursor: string): string => (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "")

/**
 * Every page of a list Roblox pages with a cursor, or null if any page
 * failed: a list missing a page would read as everything on it removed.
 * Most lists keep their items in `data` and the next cursor in
 * `nextPageCursor`; the friends list doesn't.
 */
export const allPages = async <T = any>(
	url: (cursor: string) => string,
	{ maxPages = Infinity, items = "data", next = "nextPageCursor" } = {},
): Promise<T[] | null> => {
	const all: T[] = []
	let cursor = ""

	for (let page = 0; page < maxPages; page++) {
		const json = await getJson(url(cursor))

		if (!json) {
			return null
		}

		all.push(...((json[items] as T[] | undefined) ?? []))
		cursor = json[next] ?? ""

		if (!cursor) {
			break
		}
	}

	return all
}

/** Everyone on someone's friends list, or null if a page of it failed. */
export const friendIdsOf = async (userId: number): Promise<number[] | null> =>
	(
		await allPages<{ id: number }>(
			(cursor) =>
				`https://friends.roblox.com/v1/users/${userId}/friends/find?limit=50${cursorParam(cursor)}`,
			{ items: "PageItems", next: "NextCursor" },
		)
	)?.map((friend) => friend.id) ?? null

export interface RobloxUser {
	id: number
	name: string
	displayName: string
}

/** Users as they are now, banned ones included, so a log can name someone gone. */
export const getUsers = (userIds: readonly number[]): Promise<RobloxUser[]> =>
	inBatches(
		userIds,
		BATCH.users,
		async (batch) =>
			(await postJson<{ data?: RobloxUser[] }>(USERS, { userIds: batch, excludeBannedUsers: false }))
				?.data,
	)

/** Where someone is, as Roblox's presence API says: 0 offline, 1 online, 2 in a game, 3 in Studio. */
export interface RobloxPresence {
	userId: number
	userPresenceType: number
	lastLocation?: string
	placeId?: number | null
	rootPlaceId?: number | null
	gameId?: string | null
	universeId?: number | null
}

export const getPresences = (userIds: readonly number[]): Promise<RobloxPresence[]> =>
	inBatches(
		userIds,
		BATCH.presence,
		async (batch) =>
			(await postJson<{ userPresences?: RobloxPresence[] }>(PRESENCE, { userIds: batch }))
				?.userPresences,
	)
