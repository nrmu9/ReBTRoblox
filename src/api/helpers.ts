import { api, orNull, pages } from "@/api"
import { BATCH, inBatches } from "@/api/batches"
import type { UserId } from "@/api/ids"

export { BATCH, chunks, inBatches } from "@/api/batches"
export type { RobloxUser } from "@/api/endpoints/users"
export type { RobloxPresence } from "@/api/endpoints/presence"

// None of these throw. A failed request answers null or nothing.

/** Null if any page failed. Uncached, so use `ownFriends` from "@/api/cache" for the signed-in user. */
export const friendIdsOf = (userId: UserId): Promise<UserId[] | null> => pages(api.friends.find, { userId })

/** Uncached for change checks. Use `users` from "@/api/cache" elsewhere. Includes banned users. */
export const getUsers = (userIds: readonly UserId[]) =>
	inBatches(userIds, BATCH.users, (batch) => orNull(api.users.byIds({ userIds: batch })))

/** Uncached for change checks. Use `presence` from "@/api/cache" elsewhere. */
export const getPresences = (userIds: readonly UserId[]) =>
	inBatches(userIds, BATCH.presence, (batch) => orNull(api.presence.ofUsers({ userIds: batch })))
