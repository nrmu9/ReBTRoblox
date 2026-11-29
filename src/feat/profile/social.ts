import { btrLocalStorage } from "@/core/storage"
import { getJson } from "@/core/util"
import { BATCH, chunks, friendIdsOf } from "@/rbx/requests"
import { xsrfFetch } from "@/rbx/RobloxApi"
import { ageCheckFrom, mutualIds, readInsights, type FriendInsight } from "@/feat/profile/socialFacts"

// The requests behind what the profile and friends page show about someone
// and you, each asked once and kept: your own friends list for a few
// minutes, everything else for as long as the page is open.

/** How long your own friends list, and who you share with someone, are kept between pages. */
const FRIENDS_KEPT_FOR = 5 * 60e3

/** How many users one multiProfileInsights request is asked about. */
const INSIGHTS_BATCH = 50

/** A JSON POST that Roblox wants its CSRF token for: its answer, or null if it failed. */
export const postWithXsrf = async <T = any>(url: string, body: unknown): Promise<T | null> => {
	try {
		const res = await xsrfFetch(url, {
			method: "POST",
			credentials: "include",
			xsrf: true,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		})

		return res.ok ? ((await res.json()) as T) : null
	} catch {
		return null
	}
}

let ownFriends: { userId: number; ids: Promise<number[] | null> } | null = null

/** Your own friends, kept for a few minutes so every profile doesn't ask again. */
export const getOwnFriendIds = (me: number): Promise<number[] | null> => {
	if (ownFriends?.userId !== me) {
		const key = `friendIds-${me}`
		const cached = btrLocalStorage.getItem<number[]>(key)

		const ids = cached
			? Promise.resolve(cached)
			: friendIdsOf(me).then((ids) => {
					if (ids) {
						btrLocalStorage.setItem(key, ids, { expires: Date.now() + FRIENDS_KEPT_FOR })
					} else {
						ownFriends = null
					}
					return ids
				})

		ownFriends = { userId: me, ids }
	}

	return ownFriends.ids
}

const mutuals = new Map<string, Promise<number[] | null>>()

// Roblox's own pages ask profile insights for this many, so a longer list may
// have been cut short, and is then worked out from both friends lists.
const INSIGHTS_MAY_CUT_AT = 8

/**
 * The friends you have in common with `userId`. Roblox's profile insights say
 * in one request, as RoValra asks; only when its list is long enough that it
 * may have been cut short are their whole friends list and yours compared.
 * Kept for a few minutes, so the Mutuals tab their count links to doesn't ask
 * again.
 */
export const getMutualFriendIds = (me: number, userId: number): Promise<number[] | null> => {
	const key = `mutualFriends-${me}-${userId}`
	let found = mutuals.get(key)

	if (!found) {
		found = (async () => {
			const cached = btrLocalStorage.getItem<number[]>(key)

			if (cached) {
				return cached
			}

			const listed = (await getFriendInsights([userId]).get(userId))?.mutual

			if (listed && listed.length < INSIGHTS_MAY_CUT_AT) {
				btrLocalStorage.setItem(key, listed, { expires: Date.now() + FRIENDS_KEPT_FOR })
				return listed
			}

			// Nothing listed means none in common.
			if (listed === null || listed === undefined) {
				return []
			}

			const mine = await getOwnFriendIds(me)
			// Without friends of your own there is nobody to share, and their list isn't asked for.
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

const insights = new Map<number, Promise<FriendInsight | null>>()

/**
 * What Roblox's profile insights say about each of `userIds` and you, asked
 * for together and kept for the page. Only friends have an origin and an age.
 */
export const getFriendInsights = (userIds: readonly number[]): Map<number, Promise<FriendInsight | null>> => {
	const missing = [...new Set(userIds)].filter((id) => !insights.has(id))

	for (const batch of chunks(missing, INSIGHTS_BATCH)) {
		const answer = postWithXsrf("https://apis.roblox.com/profile-insights-api/v1/multiProfileInsights", {
			userIds: batch.map(String),
			rankingStrategy: "tc_info_boost",
		}).then(readInsights)

		for (const id of batch) {
			insights.set(
				id,
				answer.then((byUser) => byUser.get(id) ?? null),
			)
		}
	}

	return new Map(userIds.map((id) => [id, insights.get(id)!]))
}

/** Whether `userId` follows you. Null if Roblox didn't say. */
export const followsYou = async (userId: number): Promise<boolean | null> => {
	const json = await postWithXsrf<{ followings?: { userId: number; isFollowed: boolean }[] }>(
		"https://friends.roblox.com/v1/user/following-exists",
		{ targetUserIds: [userId] },
	)
	const entry = json?.followings?.find((following) => following.userId === userId)

	return typeof entry?.isFollowed === "boolean" ? entry.isFollowed : null
}

// The items Roblox gives everyone who completes its age check. Owning either
// means they did it; both are checked in case one was taken off.
const AGE_CHECK_ITEMS = [119934643965525, 121199209890990]

/** Whether someone did Roblox's age check, or null if their inventory doesn't say. */
export const isAgeChecked = async (userId: number): Promise<boolean | null> => {
	const owned: (boolean | null)[] = []

	for (const itemId of AGE_CHECK_ITEMS) {
		const answer = await getJson(
			`https://inventory.roblox.com/v1/users/${userId}/items/0/${itemId}/is-owned`,
		)
		owned.push(typeof answer === "boolean" ? answer : null)

		// Only a no leaves anything to find out from the next one.
		if (answer !== false) {
			break
		}
	}

	return ageCheckFrom(owned)
}

/**
 * Whether someone verified their identity with an ID, as Roblox's talent
 * service says. Null when it has no record of them, as for most people.
 */
export const isIdVerified = async (userId: number): Promise<boolean | null> => {
	const json = await getJson<{ data?: { userId: number; isVerified: boolean }[] }>(
		`https://apis.roblox.com/talent/v1/users/verification?userIds=${userId}`,
	)
	const entry = json?.data?.find((user) => user.userId === userId)

	return typeof entry?.isVerified === "boolean" ? entry.isVerified : null
}

/** Headshot addresses by user id, for those Roblox has one ready for. */
export const getHeadshots = async (
	userIds: readonly number[],
	size: "48x48" | "150x150",
): Promise<Map<number, string>> => {
	const urls = new Map<number, string>()

	for (const batch of chunks(userIds, BATCH.thumbnails)) {
		const json = await getJson(
			`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${batch.join(",")}&size=${size}&format=Webp&isCircular=false`,
		)

		for (const thumb of json?.data ?? []) {
			if (Number.isSafeInteger(thumb?.targetId) && typeof thumb.imageUrl === "string") {
				urls.set(thumb.targetId, thumb.imageUrl)
			}
		}
	}

	return urls
}
