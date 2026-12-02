import { btrLocalStorage } from "@/platform/localStorage"
import { api, orNull } from "@/api"
import { ownFriends, thumbnails } from "@/api/cache"
import { chunks, friendIdsOf } from "@/api/helpers"
import { ageCheckFrom, mutualIds, readInsights, type FriendInsight } from "@/features/profile/socialFacts"

const FRIENDS_KEPT_FOR = 5 * 60e3

const INSIGHTS_BATCH = 50

const mutuals = new Map<string, Promise<number[] | null>>()

// Roblox's own pages ask profile insights for this many, so a longer list may be cut short.
const INSIGHTS_MAY_CUT_AT = 8

export const getMutualFriendIds = (me: number, userId: number): Promise<number[] | null> => {
	const key = `mutualFriends-${me}-${userId}`
	let found = mutuals.get(key)

	if (!found) {
		found = (async () => {
			const cached = btrLocalStorage.getItem<number[]>(key)

			if (cached) {
				return cached
			}

			const insight = await getFriendInsights([userId]).get(userId)
			const listed = insight?.mutual

			if (listed && listed.length < INSIGHTS_MAY_CUT_AT) {
				btrLocalStorage.setItem(key, listed, { expires: Date.now() + FRIENDS_KEPT_FOR })
				return listed
			}

			// Nothing listed means none in common; a failed ask is worked out from both lists below.
			if (insight !== undefined && !listed) {
				return []
			}

			const mine = await ownFriends.ids(me)
			const theirs = mine?.length ? await friendIdsOf(userId) : []

			if (!mine || !theirs) {
				mutuals.delete(key)
				return null
			}

			const shared = mutualIds(theirs, mine)
			btrLocalStorage.setItem(key, shared, { expires: Date.now() + FRIENDS_KEPT_FOR })
			return shared
		})()

		mutuals.set(key, found)
	}

	return found
}

const insights = new Map<number, Promise<FriendInsight | null | undefined>>()

/** Only friends have an origin and an age. */
/** Null when Roblox has nothing on them, undefined when it couldn't be asked (and is asked again next time). */
export const getFriendInsights = (
	userIds: readonly number[],
): Map<number, Promise<FriendInsight | null | undefined>> => {
	const missing = [...new Set(userIds)].filter((id) => !insights.has(id))

	for (const batch of chunks(missing, INSIGHTS_BATCH)) {
		const answer = orNull(
			api.profiles.insights({ userIds: batch, rankingStrategy: "tc_info_boost" }),
		).then((json) => (json === null ? null : readInsights(json)))

		for (const id of batch) {
			const insight = answer.then((byUser) => {
				if (!byUser) {
					if (insights.get(id) === insight) {
						insights.delete(id)
					}

					return undefined
				}

				return byUser.get(id) ?? null
			})

			insights.set(id, insight)
		}
	}

	return new Map(userIds.map((id) => [id, insights.get(id)!]))
}

export const followsYou = async (userId: number): Promise<boolean | null> => {
	const followings = await orNull(api.friends.followingExists({ userIds: [userId] }))
	return followings?.find((following) => following.userId === userId)?.isFollowed ?? null
}

// Roblox gives these to everyone who completes its age check; both in case one is taken off.
const AGE_CHECK_ITEMS = [119934643965525, 121199209890990]

export const isAgeChecked = async (userId: number): Promise<boolean | null> => {
	const owned: (boolean | null)[] = []

	for (const itemId of AGE_CHECK_ITEMS) {
		const answer = await orNull(api.inventory.isOwned({ userId, itemType: 0, id: itemId }))
		owned.push(answer)

		// Only a no leaves anything to find out from the next one.
		if (answer !== false) {
			break
		}
	}

	return ageCheckFrom(owned)
}

/** Null when Roblox's talent service has no record of them, as for most people. */
export const isIdVerified = async (userId: number): Promise<boolean | null> => {
	const found = await orNull(api.profiles.idVerification({ userIds: [userId] }))
	return found?.find((user) => user.userId === userId)?.isVerified ?? null
}

export const getHeadshots = (
	userIds: readonly number[],
	size: "48x48" | "150x150",
): Promise<Map<number, string>> =>
	thumbnails.getMany("AvatarHeadShot", userIds, size, { format: "Webp", placeholders: true })
