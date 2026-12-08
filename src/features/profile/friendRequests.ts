import { backgroundScript } from "@/platform/messaging"
import { onRobloxResponse } from "@/api/robloxResponses"
import { SETTINGS } from "@/platform/settings"
import { readRequests, type FriendRequest } from "@/features/profile/friendRequestFacts"
import { api, pages, succeeded } from "@/api"
import { readFriendRequests } from "@/api/endpoints/friends"
import { users } from "@/api/cache"
import { joinDates } from "@/features/profile/insights"
import { toUserId, type UserId } from "@/api/ids"

const REQUESTS = "https://friends.roblox.com/v1/my/friends/requests"
const PAGE_LIMIT = 100
// Roblox's own page has usually answered by then. After that the card asks for itself.
const WAIT_FOR_PAGE = 4000

const known = new Map<number, FriendRequest>()
const answered = new Set<number>()
const listeners = new Set<() => void>()

let everything: Promise<FriendRequest[] | null> | null = null

const changed = () => {
	for (const listener of listeners) {
		listener()
	}
}

const remember = (requests: readonly FriendRequest[]) => {
	for (const request of requests) {
		if (!answered.has(request.userId)) {
			known.set(request.userId, request)
		}
	}

	changed()
}

let listening = false

/** Reuses the pages Roblox's own list loads, and notes requests answered on its cards. */
export const listenForRequests = (): void => {
	if (listening) {
		return
	}

	listening = true
	onRobloxResponse(
		(url) => url.startsWith(REQUESTS),
		(json) => remember(readRequests(readFriendRequests(json)?.items ?? [])),
	)

	document.addEventListener(
		"click",
		(event) => {
			const target = event.target instanceof Element ? event.target : null
			const button = target?.closest(".accept-friend, .ignore-friend, .ignore-button")

			if (!button || button.closest(".btr-request-results")) {
				return
			}

			// Ignore all asks first, so the list is only asked for again rather than emptied.
			if (button.classList.contains("ignore-button")) {
				everything = null
			} else {
				forget(toUserId(Number(button.closest(".avatar-card")?.id)))
			}

			changed()
		},
		true,
	)
}

const forget = (userId: UserId) => {
	answered.add(userId)
	known.delete(userId)
}

export const findRequest = (userId: UserId): Promise<FriendRequest | null> =>
	new Promise((resolve) => {
		const found = known.get(userId)

		if (found) {
			resolve(found)
			return
		}

		const check = () => {
			const request = known.get(userId)

			if (request) {
				done(request)
			}
		}

		const timer = setTimeout(() => {
			void loadAllRequests().then(() => done(known.get(userId) ?? null))
		}, WAIT_FOR_PAGE)

		const done = (request: FriendRequest | null) => {
			clearTimeout(timer)
			listeners.delete(check)
			resolve(request)
		}

		listeners.add(check)
	})

/** Every request in Roblox's order. Fetched once until one is answered elsewhere. */
export const loadAllRequests = (onProgress?: (count: number) => void): Promise<FriendRequest[] | null> => {
	if (!everything) {
		const loading = pages(
			api.friends.requests,
			{},
			{ onPage: (read) => onProgress?.(read * PAGE_LIMIT) },
		).then((entries) => {
			if (!entries) {
				everything = null
				return null
			}

			const requests = readRequests(entries)
			remember(requests)
			return requests
		})

		everything = loading
	}

	return everything.then((requests) => requests?.filter((request) => !answered.has(request.userId)) ?? null)
}

/** When each account was made, from the same insights Roblox's own pages read. */
export const loadJoinDates = joinDates

export interface RequesterName {
	name: string
	displayName: string
	verified: boolean
}

export const loadNames = async (userIds: readonly UserId[]): Promise<ReadonlyMap<number, RequesterName>> => {
	const found = new Map<number, RequesterName>()

	for (const [userId, user] of await users.getMany(userIds)) {
		found.set(userId, { name: user.name, displayName: user.displayName, verified: user.hasVerifiedBadge })
	}

	return found
}

export const answerRequest = async (userId: UserId, accept: boolean): Promise<boolean> => {
	const ok = await succeeded(
		accept ? api.friends.acceptRequest({ userId }) : api.friends.declineRequest({ userId }),
	)

	if (ok) {
		forget(userId)
		changed()

		// Roblox's own buttons are seen by the page hook; these aren't.
		if (SETTINGS.get("profile.friendLog")) {
			backgroundScript.send("ownFriendAction", {
				otherId: userId,
				action: accept ? "accept" : "decline",
			})
		}
	}

	return ok
}
