import { api } from "@/api"
import { Batcher, type Ask } from "@/api/cache/batcher"
import { BATCH } from "@/api/batches"
import type { AwardedDate } from "@/api/endpoints/badges"

// Roblox allows about 10 awarded dates calls a minute, and badges are rarely won while a page is open.
const AWARDED_TTL = 15 * 60e3

/** When someone got a badge, as Roblox's ISO date ("" if it sent none), or false when they don't have it. */
export type Awarded = string | false

interface AwardedKey {
	userId: number
	badgeId: number
}

/** Every badge asked about: its date, or false for one Roblox left out of its answer. */
export const awardedByBadge = (
	badgeIds: readonly number[],
	found: readonly AwardedDate[],
): Map<number, Awarded> => {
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
		const userId = keys[0]?.userId ?? 0
		const badgeIds = keys.map((key) => key.badgeId)
		const found = await api.badges.awardedDates({ userId, badgeIds })

		return new Map(
			[...awardedByBadge(badgeIds, found)].map(([badgeId, date]) => [keyOf({ userId, badgeId }), date]),
		)
	},
})

/** Which badges someone has and when they got them; asks made together share one request per 100. */
export const awarded = {
	/** Null when the request failed. */
	get: (userId: number, badgeId: number, ask?: Ask): Promise<Awarded | null> =>
		batcher.get({ userId, badgeId }, ask),

	/** By badge id, leaving out any whose request failed. */
	getMany: async (
		userId: number,
		badgeIds: readonly number[],
		ask?: Ask,
	): Promise<Map<number, Awarded>> => {
		const ids = [...new Set(badgeIds)]
		const found = await batcher.getMany(
			ids.map((badgeId) => ({ userId, badgeId })),
			ask,
		)
		const out = new Map<number, Awarded>()

		for (const badgeId of ids) {
			const date = found.get(keyOf({ userId, badgeId }))

			if (date !== undefined) {
				out.set(badgeId, date)
			}
		}

		return out
	},
}
