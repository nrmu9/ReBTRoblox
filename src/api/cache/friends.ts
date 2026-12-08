import { onWrite, type EndpointName } from "@/api"
import { users } from "@/api/cache/users"
import type { RobloxUser } from "@/api/endpoints/users"
import { btrLocalStorage } from "@/platform/localStorage"
import { friendIdsOf } from "@/api/helpers"
import { MINUTE } from "@/util/time"
import type { UserId } from "@/api/ids"

// Shared across this site's tabs for a few minutes.
const FRIENDS_TTL = 5 * MINUTE
const storageKey = (me: UserId) => `friendIds-${me}` as const

const FRIEND_WRITES: readonly EndpointName[] = ["friends.unfriend", "friends.acceptRequest"]

let current: { me: UserId; at: number; ids: Promise<UserId[] | null> } | null = null

const forget = () => {
	if (current) {
		btrLocalStorage.removeItem(storageKey(current.me))
	}
	current = null
}

onWrite((name) => {
	if (FRIEND_WRITES.includes(name)) {
		forget()
	}
})

// An empty list isn't stored. A first friend added on Roblox's own pages would otherwise stay hidden for minutes.
const load = async (me: UserId): Promise<UserId[] | null> => {
	const stored = btrLocalStorage.getItem(storageKey(me))

	if (stored?.length) {
		return stored
	}

	const ids = await friendIdsOf(me)

	if (ids?.length && current?.me === me) {
		btrLocalStorage.setItem(storageKey(me), ids, { expires: Date.now() + FRIENDS_TTL })
	}

	return ids
}

export const ownFriends = {
	/** Null if any page of the list failed. */
	ids(me: UserId): Promise<UserId[] | null> {
		if (current?.me === me && Date.now() - current.at < FRIENDS_TTL) {
			return current.ids
		}

		const entry = { me, at: Date.now(), ids: Promise.resolve<UserId[] | null>(null) }
		current = entry
		entry.ids = load(me).then((ids) => {
			if (!ids && current === entry) {
				current = null
			}
			return ids
		})

		return entry.ids
	},

	async users(me: UserId): Promise<RobloxUser[] | null> {
		const ids = await this.ids(me)
		return ids && (await users.list(ids))
	},

	/** For friend changes made outside the api client. */
	forget,
}
