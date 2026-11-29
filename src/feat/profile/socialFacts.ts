// What Roblox's answers say about someone and you, read without touching the
// page or the network so it can be tested on its own.

/** What Roblox's profile insights say about a friendship. */
export interface FriendInsight {
	/** Where the friend request was sent from, as Roblox numbers it. */
	origin: number | null
	/** When you became friends, in ms. */
	since: number | null
	/** The friends you have in common, as far as Roblox listed them; null if it said nothing. */
	mutual: number[] | null
}

export interface FriendOrigin {
	text: string
	icon: string
}

// Roblox's numbers for where a friend request came from. Its own site names
// only a few of them; the rest are as other extensions have worked them out.
const FRIEND_ORIGINS: Record<number, FriendOrigin> = {
	1: { text: "Friended from search", icon: "icon-filled-magnifying-glass" },
	2: { text: "Friended in an experience", icon: "icon-regular-controller" },
	3: { text: "Friended from their profile", icon: "icon-filled-person" },
	4: { text: "Friended from QQ contacts", icon: "icon-filled-smartphone-portrait" },
	5: { text: "Friended from WeChat contacts", icon: "icon-filled-smartphone-portrait" },
	6: { text: "Friended with a QR code", icon: "icon-filled-squares-grid-qr" },
	7: { text: "Friended from a shared profile", icon: "icon-filled-person" },
	8: { text: "Friended from phone contacts", icon: "icon-filled-smartphone-portrait" },
	9: { text: "Friended with a friend link", icon: "icon-regular-person-plus" },
	10: { text: "Friended from People You May Know", icon: "icon-filled-two-people" },
	11: { text: "Friended from a school member list", icon: "icon-filled-two-people" },
	12: { text: "Friended from the Friends page", icon: "icon-filled-two-people" },
}

/** How to say where a friendship started, or null for a source Roblox hasn't been seen to use. */
export const friendOrigin = (origin: number | null): FriendOrigin | null =>
	(origin !== null && FRIEND_ORIGINS[origin]) || null

// Roblox's numbers for each kind of insight.
const INSIGHT_MUTUAL_FRIENDS = 1
const INSIGHT_FRIEND_ORIGIN = 2
const INSIGHT_FRIENDSHIP_AGE = 4

const asRecord = (value: unknown): Record<string, any> | null =>
	typeof value === "object" && value !== null ? (value as Record<string, any>) : null

/**
 * The insights about each user in an answer from profile-insights-api's
 * multiProfileInsights, by user id. Anything malformed is left out.
 */
export const readInsights = (json: unknown): Map<number, FriendInsight> => {
	const byUser = new Map<number, FriendInsight>()
	const users = asRecord(json)?.userInsights

	if (!Array.isArray(users)) {
		return byUser
	}

	for (const user of users) {
		const userId = Number(asRecord(user)?.targetUser)
		const insights = asRecord(user)?.profileInsights

		if (!Number.isSafeInteger(userId) || userId <= 0 || !Array.isArray(insights)) {
			continue
		}

		const found: FriendInsight = { origin: null, since: null, mutual: null }

		for (const insight of insights) {
			const entry = asRecord(insight)

			if (entry?.insightCase === INSIGHT_MUTUAL_FRIENDS) {
				// Keyed by user id.
				const ids = Object.keys(asRecord(entry.mutualFriendInsight?.mutualFriends) ?? {})
					.map(Number)
					.filter((id) => Number.isSafeInteger(id) && id > 0)
				found.mutual = ids
			} else if (entry?.insightCase === INSIGHT_FRIEND_ORIGIN) {
				const origin = entry.friendRequestOriginInsight?.friendRequestOriginSource
				found.origin = Number.isSafeInteger(origin) ? origin : null
			} else if (entry?.insightCase === INSIGHT_FRIENDSHIP_AGE) {
				const seconds = Number(entry.friendshipAgeInsight?.friendsSinceDateTime?.seconds)
				found.since = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null
			}
		}

		byUser.set(userId, found)
	}

	return byUser
}

/** The friends two lists have in common, in the order of the first. */
export const mutualIds = (theirs: readonly number[], mine: readonly number[]): number[] => {
	const own = new Set(mine)
	return [...new Set(theirs)].filter((id) => own.has(id))
}

/**
 * Whether someone did Roblox's age check, from whether they own each of the
 * items Roblox gives for it: true if any says so, null if any couldn't be
 * told (a hidden inventory) and none said yes, otherwise false.
 */
export const ageCheckFrom = (owned: readonly (boolean | null)[]): boolean | null =>
	owned.includes(true) ? true : owned.includes(null) ? null : false
