import { api, endpointOf, orNull } from "@/api"
import type { GroupMembership } from "@/api/endpoints/groups"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { btrLocalStorage } from "@/platform/localStorage"
import { loggedInUserPromise } from "@/runtime/user"

// Someone's communities, asked once per page for every feature that needs them.

const KEPT_FOR = 10 * 60e3

const readRoles = endpointOf("groups.rolesOf").parse
const ownKey = (userId: number) => `ownCommunities-${userId}`

const lists = new Map<number, { at: number; list: Promise<GroupMembership[] | null> }>()

export interface MembershipsOptions {
	/** Waits for the answer Roblox's own page asks for, where it asks for one. */
	reuse?: boolean
}

/** Every community someone is in, with their role, or null when the request failed. */
export const memberships = (
	userId: number,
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

/** The ids of your own communities, remembered across pages for a few minutes; empty when unknown. */
export const ownCommunityIds = async (me: number, options?: MembershipsOptions): Promise<Set<number>> => {
	const saved = btrLocalStorage.getItem<unknown>(ownKey(me))

	if (Array.isArray(saved)) {
		return new Set(saved.filter((id): id is number => typeof id === "number"))
	}

	const found = await memberships(me, options)
	return new Set(found?.map((entry) => entry.group.id))
}

/** After joining or leaving, so the next ask goes to Roblox. */
export const forgetMemberships = (userId: number): void => {
	lists.delete(userId)
	btrLocalStorage.removeItem(ownKey(userId))
}
