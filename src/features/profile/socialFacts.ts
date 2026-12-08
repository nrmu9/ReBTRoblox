import type { UserInsights } from "@/api/endpoints/profiles"
import type { UserId } from "@/api/ids"

export interface FriendInsight {
	/** Where the friend request was sent from, as Roblox numbers it. */
	origin: number | null
	/** When you became friends, in ms. */
	since: number | null
	/** The friends you have in common, as far as Roblox listed them. Null if it said nothing. */
	mutual: UserId[] | null
}

export interface FriendOrigin {
	text: string
	icon: string
}

// Roblox's site names only a few of these. The rest are as other extensions worked them out.
const FRIEND_ORIGINS: Record<number, FriendOrigin> = {
	1: { text: "Friended from search", icon: "icon-filled-magnifying-glass" },
	2: { text: "Friended in an experience", icon: "icon-regular-controller" },
	// Either of you could have sent it.
	3: { text: "Friended from a profile", icon: "icon-filled-person" },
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

export const friendOrigin = (origin: number | null): FriendOrigin | null =>
	(origin !== null && FRIEND_ORIGINS[origin]) || null

// Roblox's numbers for each kind of insight.
const INSIGHT_MUTUAL_FRIENDS = 1
const INSIGHT_FRIEND_ORIGIN = 2
const INSIGHT_FRIENDSHIP_AGE = 4

export const readInsights = (users: readonly UserInsights[] | null): Map<number, FriendInsight> => {
	const byUser = new Map<number, FriendInsight>()

	for (const { targetUser, profileInsights } of users ?? []) {
		const found: FriendInsight = { origin: null, since: null, mutual: null }

		for (const insight of profileInsights) {
			if (insight.insightCase === INSIGHT_MUTUAL_FRIENDS) {
				found.mutual = insight.mutualFriendInsight?.mutualFriends ?? []
			} else if (insight.insightCase === INSIGHT_FRIEND_ORIGIN) {
				found.origin = insight.friendRequestOriginInsight?.friendRequestOriginSource ?? null
			} else if (insight.insightCase === INSIGHT_FRIENDSHIP_AGE) {
				found.since = insight.friendshipAgeInsight?.friendsSinceDateTime ?? null
			}
		}

		byUser.set(targetUser, found)
	}

	return byUser
}

export const mutualIds = <K extends number>(theirs: readonly K[], mine: readonly K[]): K[] => {
	const own = new Set(mine)
	return [...new Set(theirs)].filter((id) => own.has(id))
}
