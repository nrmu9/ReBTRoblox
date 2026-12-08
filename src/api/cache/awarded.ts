import { api } from "@/api"
import { Batcher, type Ask } from "@/api/cache/batcher"
import { BATCH } from "@/api/batches"
import type { AwardedDate } from "@/api/endpoints/badges"
import { MINUTE } from "@/util/time"
import { type BadgeId, toUserId, type UserId } from "@/api/ids"

// Roblox allows about 10 awarded dates calls a minute. Badges are rarely won while a page is open.
const AWARDED_TTL = 15 * MINUTE

/** The ISO date a badge was awarded, or false when it isn't owned. The date is "" when Roblox sent none. */
export type Awarded = string | false

interface AwardedKey {
	userId: UserId
	badgeId: BadgeId
}

/** Roblox leaves unowned badges out of its answer. */
export const awardedByBadge = (
	badgeIds: readonly BadgeId[],
	found: readonly AwardedDate[],
): Map<BadgeId, Awarded> => {
	const dates = new Map(found.map((entry) => [entry.badgeId, entry.awardedDate]))
	return new Map(badgeIds.map((id) => [id, dates.get(id) ?? false]))
}

const keyOf = ({ userId, badgeId }: AwardedKey) => `${userId}:${badgeId}`

const batcher = new Batcher<AwardedKey, Awarded>({
	max: BATCH.awardedDates,
	ttl: AWARDED_TTL,
	key: keyOf,
	group: ({ userId }) => String(userId),
	load: async (keys) => {
		const userId = keys[0]?.userId ?? toUserId(0)
		const badgeIds = keys.map((key) => key.badgeId)
		const found = await api.badges.awardedDates({ userId, badgeIds })

		return new Map(
			[...awardedByBadge(badgeIds, found)].map(([badgeId, date]) => [keyOf({ userId, badgeId }), date]),
		)
	},
})

export const awarded = {
	get: (userId: UserId, badgeId: BadgeId, ask?: Ask): Promise<Awarded | null> =>
		batcher.get({ userId, badgeId }, ask),

	getMany: async (
		userId: UserId,
		badgeIds: readonly BadgeId[],
		ask?: Ask,
	): Promise<Map<BadgeId, Awarded>> => {
		const ids = [...new Set(badgeIds)]
		const found = await batcher.getMany(
			ids.map((badgeId) => ({ userId, badgeId })),
			ask,
		)
		const out = new Map<BadgeId, Awarded>()

		for (const badgeId of ids) {
			const date = found.get(keyOf({ userId, badgeId }))

			if (date !== undefined) {
				out.set(badgeId, date)
			}
		}

		return out
	},
}
