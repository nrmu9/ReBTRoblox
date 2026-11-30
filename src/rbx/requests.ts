import { api, orNull } from "@/api"
import { robloxRequest } from "@/api/request"
import { BATCH, inBatches } from "@/rbx/batches"

export { BATCH, chunks, inBatches } from "@/rbx/batches"
export type { RobloxUser } from "@/api/endpoints/users"
export type { RobloxPresence } from "@/api/endpoints/presence"

// None of these throw: a failed request answers null or nothing.

/** @deprecated use a typed endpoint from `api` in "@/api"; this POST isn't registered, so the write guard blocks it */
export const postJson = <T = any>(url: string, body: unknown): Promise<T | null> =>
	robloxRequest({ url, method: "POST", json: body, csrf: false }).then(
		(json) => json as T,
		() => null,
	)

export const cursorParam = (cursor: string): string => (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "")

/** Null if any page failed: a list missing a page would read as its items removed. */
export const allPages = async <T = any>(
	url: (cursor: string) => string,
	{ maxPages = Infinity, items = "data", next = "nextPageCursor" } = {},
): Promise<T[] | null> => {
	const all: T[] = []
	let cursor = ""

	for (let page = 0; page < maxPages; page++) {
		const json = await orNull(robloxRequest<Record<string, any> | null>({ url: url(cursor) }))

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

/** Null if any page failed. Uncached; for the signed-in user, `ownFriends` in "@/api/cache" keeps it. */
export const friendIdsOf = async (userId: number): Promise<number[] | null> => {
	const ids: number[] = []
	let cursor = ""

	do {
		const page = await orNull(api.friends.find({ userId, cursor }))

		if (!page) {
			return null
		}

		ids.push(...page.items)
		cursor = page.next
	} while (cursor)

	return ids
}

/** Uncached, for change checks; anything else uses `users` in "@/api/cache". Banned users included. */
export const getUsers = (userIds: readonly number[]) =>
	inBatches(userIds, BATCH.users, (batch) => orNull(api.users.byIds({ userIds: batch })))

/** Uncached, for change checks; anything else uses `presence` in "@/api/cache". */
export const getPresences = (userIds: readonly number[]) =>
	inBatches(userIds, BATCH.presence, (batch) => orNull(api.presence.ofUsers({ userIds: batch })))
