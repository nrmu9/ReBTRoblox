import { api, orNull, pages } from "@/api"
import { BATCH, inBatches } from "@/api/batches"

export { BATCH, chunks, inBatches } from "@/api/batches"
export type { RobloxUser } from "@/api/endpoints/users"
export type { RobloxPresence } from "@/api/endpoints/presence"

// None of these throw: a failed request answers null or nothing.

/** Null if any page failed. Uncached; for the signed-in user, `ownFriends` in "@/api/cache" keeps it. */
export const friendIdsOf = (userId: number): Promise<number[] | null> => pages(api.friends.find, { userId })

/** Uncached, for change checks; anything else uses `users` in "@/api/cache". Banned users included. */
export const getUsers = (userIds: readonly number[]) =>
	inBatches(userIds, BATCH.users, (batch) => orNull(api.users.byIds({ userIds: batch })))

/** Uncached, for change checks; anything else uses `presence` in "@/api/cache". */
export const getPresences = (userIds: readonly number[]) =>
	inBatches(userIds, BATCH.presence, (batch) => orNull(api.presence.ofUsers({ userIds: batch })))
