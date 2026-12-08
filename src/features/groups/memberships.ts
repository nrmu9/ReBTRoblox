import { api, orNull } from "@/api"
import { groups, type GroupMembership } from "@/api/endpoints/groups"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { btrLocalStorage } from "@/platform/localStorage"
import { loggedInUserPromise } from "@/runtime/user"
import { MINUTE } from "@/util/time"
import type { UserId } from "@/api/ids"

const KEPT_FOR = 10 * MINUTE

const readRoles = groups.rolesOf.parse
const ownKey = (userId: UserId) => `ownCommunities-${userId}` as const

const lists = new Map<number, { at: number; list: Promise<GroupMembership[] | null> }>()

export interface MembershipsOptions {
	reuse?: boolean
}

/** Null when the request failed. */
export const memberships = (
	userId: UserId,
	{ reuse = true }: MembershipsOptions = {},
): Promise<GroupMembership[] | null> => {
	const kept = lists.get(userId)

	if (kept && Date.now() - kept.at < KEPT_FOR) {
		return kept.list
	}

	const url = `https://groups.roblox.com/v1/users/${userId}/groups/roles`
	const list = (
		reuse
			? waitForRobloxResponse(
					(responseUrl, json) => responseUrl.startsWith(url) && readRoles(json) !== null,
				)
			: Promise.resolve(null)
	).then((json) => (json ? readRoles(json) : orNull(api.groups.rolesOf({ userId }))))

	lists.set(userId, { at: Date.now(), list })

	void Promise.all([list, loggedInUserPromise]).then(([found, me]) => {
		if (!found) {
			if (lists.get(userId)?.list === list) {
				lists.delete(userId)
			}
		} else if (userId === me) {
			btrLocalStorage.setItem(
				ownKey(userId),
				found.map((entry) => entry.group.id),
				{ expires: Date.now() + KEPT_FOR },
			)
		}
	})

	return list
}

export const ownCommunityIds = async (me: UserId, options?: MembershipsOptions): Promise<Set<number>> => {
	const saved = btrLocalStorage.getItem(ownKey(me))

	if (saved) {
		return new Set(saved)
	}

	const found = await memberships(me, options)
	return new Set(found?.map((entry) => entry.group.id))
}

export const forgetMemberships = (userId: UserId): void => {
	lists.delete(userId)
	btrLocalStorage.removeItem(ownKey(userId))
}
