import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { readInsights, type FriendInsight } from "@/features/profile/socialFacts"
import { readJoinDates } from "@/features/profile/friendRequestFacts"

const INSIGHTS_BATCH = 50
const INSIGHTS_TTL = 10 * 60e3

interface ProfileInsights {
	friend: FriendInsight | null
	joined: number | null
}

// Same ranking as Roblox's own pages, which decides what each answer includes.
const RANKING = "tc_info_boost"

const batcher = new Batcher<number, ProfileInsights>({
	max: INSIGHTS_BATCH,
	ttl: INSIGHTS_TTL,
	key: String,
	load: async (userIds) => {
		const json = await api.profiles.insights({ userIds, rankingStrategy: RANKING })
		const friends = readInsights(json)
		const joined = readJoinDates(json)

		return new Map(
			userIds.map((id) => [
				String(id),
				{ friend: friends.get(id) ?? null, joined: joined.get(id) ?? null },
			]),
		)
	},
})

/** Null when Roblox has nothing on them, undefined when the request failed. */
export const friendInsight = (userId: number): Promise<FriendInsight | null | undefined> =>
	batcher.get(userId).then((found) => (found ? found.friend : undefined))

/** When each account was made, leaving out the ones Roblox didn't say or couldn't be asked. */
export const joinDates = async (userIds: readonly number[]): Promise<ReadonlyMap<number, number>> => {
	const found = await batcher.getMany([...new Set(userIds)])
	const joined = new Map<number, number>()

	for (const [id, insights] of found) {
		if (insights.joined) {
			joined.set(Number(id), insights.joined)
		}
	}

	return joined
}
