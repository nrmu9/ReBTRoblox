import { getJson } from "@/core/util"

// None of these throw: a failed request answers null or nothing.

/** Roblox's max ids per request, by API. */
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

export const chunks = <T>(items: readonly T[], size: number): T[][] => {
	const groups: T[][] = []

	for (let i = 0; i < items.length; i += size) {
		groups.push(items.slice(i, i + size))
	}

	return groups
}

/** Batches run one after another, so a long list never means many requests at once. */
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

export const postJson = <T = any>(url: string, body: unknown): Promise<T | null> =>
	fetch(url, {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	})
		.then((res) => (res.ok ? (res.json() as Promise<T>) : null))
		.catch(() => null)

export const cursorParam = (cursor: string): string => (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "")

/** Null if any page failed: a list missing a page would read as its items removed. */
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

/** Banned users included, so a log can name someone gone. */
export const getUsers = (userIds: readonly number[]): Promise<RobloxUser[]> =>
	inBatches(
		userIds,
		BATCH.users,
		async (batch) =>
			(await postJson<{ data?: RobloxUser[] }>(USERS, { userIds: batch, excludeBannedUsers: false }))
				?.data,
	)

/** userPresenceType: 0 offline, 1 online, 2 in a game, 3 in Studio. */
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
