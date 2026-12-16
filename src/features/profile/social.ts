import { componentOf, waitForComponent } from "@/features/profile/profileData"
import { btrLocalStorage } from "@/platform/localStorage"
import { api, orNull } from "@/api"
import { ownFriends, thumbnails } from "@/api/cache"
import { friendIdsOf } from "@/api/helpers"
import { mutualIds, type FriendInsight } from "@/features/profile/socialFacts"
import { friendInsight } from "@/features/profile/insights"
import { keptOf } from "@/features/activity/keptView"
import { MINUTE } from "@/util/time"
import type { UserId } from "@/api/ids"

const FRIENDS_KEPT_FOR = 5 * MINUTE

const mutuals = new Map<string, Promise<UserId[] | null>>()

// Roblox's own pages ask profile insights for this many, so a longer list may be cut short.
const INSIGHTS_MAY_CUT_AT = 8

export const getMutualFriendIds = (me: UserId, userId: UserId): Promise<UserId[] | null> => {
	const key = `mutualFriends-${me}-${userId}` as const
	let found = mutuals.get(key)

	if (!found) {
		found = (async () => {
			const cached = btrLocalStorage.getItem(key)

			if (cached) {
				return cached
			}

			const insight = await getFriendInsights([userId]).get(userId)
			const listed = insight?.mutual

			if (listed && listed.length < INSIGHTS_MAY_CUT_AT) {
				btrLocalStorage.setItem(key, listed, { expires: Date.now() + FRIENDS_KEPT_FOR })
				return listed
			}

			// Nothing listed means none in common. A failed request is worked out from both lists below.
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

/**
 * Only friends have an origin and an age. Null when Roblox has nothing on them.
 * Undefined when it couldn't be asked, and it is asked again next time.
 */
export const getFriendInsights = (
	userIds: readonly UserId[],
): Map<number, Promise<FriendInsight | null | undefined>> =>
	new Map(userIds.map((id) => [id, friendInsight(id)]))

/** From the copy saved before their list was hidden. Null when it can't be worked out. */
export const savedMutualIds = async (
	me: UserId,
	userId: UserId,
): Promise<{ ids: UserId[]; at: number } | null> => {
	const [kept, mine] = await Promise.all([keptOf(userId), ownFriends.ids(me)])
	return kept?.friends && mine ? { ids: mutualIds(kept.friends.ids, mine), at: kept.friends.at } : null
}

export const followsYou = async (userId: UserId): Promise<boolean | null> => {
	const followings = await orNull(api.friends.followingExists({ userIds: [userId] }))
	return followings?.find((following) => following.userId === userId)?.isFollowed ?? null
}

// Roblox gives these to everyone who completes its age check. Both are checked in case one is taken off.
const AGE_CHECK_ITEMS = [119934643965525, 121199209890990]

const WORN_WAIT = 4000

/** Whether what they wear, as the profile page lists it, includes one. This shows even with a hidden inventory. */
const wearsAgeCheckItem = async (userId: UserId): Promise<boolean> => {
	const sent = await waitForComponent(String(userId), "CurrentlyWearing", { timeout: WORN_WAIT })
	const worn = componentOf(sent, "CurrentlyWearing")?.assets ?? []

	return worn.some((item) => AGE_CHECK_ITEMS.includes(item.assetId))
}

export const isAgeChecked = async (userId: UserId): Promise<boolean> => {
	const worn = wearsAgeCheckItem(userId)

	for (const itemId of AGE_CHECK_ITEMS) {
		const owned = await orNull(api.inventory.isOwned({ userId, itemType: 0, id: itemId }))

		if (owned) {
			return true
		}

		// A hidden inventory says no more about the next one.
		if (owned === null) {
			break
		}
	}

	return worn
}

/** Null when Roblox's talent service has no record of them, as for most people. */
export const isIdVerified = async (userId: UserId): Promise<boolean | null> => {
	const found = await orNull(api.profiles.idVerification({ userIds: [userId] }))
	return found?.find((user) => user.userId === userId)?.isVerified ?? null
}

export const getHeadshots = (
	userIds: readonly UserId[],
	size: "48x48" | "150x150",
	frame = false,
): Promise<Map<number, string>> =>
	thumbnails.getMany("AvatarHeadShot", userIds, size, { format: "Webp", placeholders: true, frame })
