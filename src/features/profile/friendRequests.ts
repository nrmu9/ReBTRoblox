import { backgroundScript, injectScript } from "@/platform/messaging"
import { robloxFriendshipLiveEvent } from "@/platform/pageEvents"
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
const listeners = new Set<() => void>()

/** How a request stopped being pending. */
export type RequestEnd = "accepted" | "ignored" | "ended"

const ended = new Map<number, RequestEnd>()

let everything: Promise<FriendRequest[] | null> | null = null
// The whole list once loaded, with requests seen since added in.
let loaded: FriendRequest[] | null = null
let version = 0

/** Changes when the list has to be loaded again, as after Ignore all. */
export const requestsVersion = (): number => version

const changed = () => {
	for (const listener of listeners) {
		listener()
	}
}

/** Called when a request arrives or stops being pending. */
export const onRequestsChanged = (listener: () => void): (() => void) => {
	listeners.add(listener)
	return () => listeners.delete(listener)
}

export const requestEnd = (userId: UserId): RequestEnd | null => ended.get(userId) ?? null

const remember = (requests: readonly FriendRequest[]) => {
	for (const request of requests) {
		if (ended.has(request.userId)) {
			continue
		}

		known.set(request.userId, request)

		if (loaded) {
			const at = loaded.findIndex((other) => other.userId === request.userId)
			if (at === -1) {
				loaded.push(request)
			} else {
				loaded[at] = request
			}
		}
	}

	changed()
}

const end = (userId: UserId, how: RequestEnd) => {
	ended.set(userId, how)
	known.delete(userId)
}

let listening = false

/** Reuses the pages Roblox's own list loads, and notes requests answered anywhere. */
export const listenForRequests = (): void => {
	if (listening) {
		return
	}

	listening = true
	onRobloxResponse(
		(url) => url.startsWith(REQUESTS),
		(json) => remember(readRequests(readFriendRequests(json)?.items ?? [])),
	)

	// Answered in another tab or on another device. Roblox's list asks again for new ones.
	injectScript.listen(robloxFriendshipLiveEvent, (notifications) => {
		let any = false

		for (const { Type: type, EventArgs: args } of notifications) {
			if (type !== "FriendshipCreated" && type !== "FriendshipDeclined") {
				continue
			}

			for (const userId of [toUserId(args.UserId1), toUserId(args.UserId2)]) {
				const pending = known.has(userId) || loaded?.some((request) => request.userId === userId)

				if (pending && !ended.has(userId)) {
					end(userId, type === "FriendshipCreated" ? "accepted" : "ended")
					any = true
				}
			}
		}

		if (any) {
			changed()
		}
	})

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
				loaded = null
				version++
			} else {
				end(
					toUserId(Number(button.closest(".avatar-card")?.id)),
					button.classList.contains("accept-friend") ? "accepted" : "ignored",
				)
			}

			changed()
		},
		true,
	)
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

/** Every pending request in Roblox's order. Fetched once until Ignore all empties the list. */
export const loadAllRequests = (onProgress?: (count: number) => void): Promise<FriendRequest[] | null> => {
	if (!everything) {
		const at = version
		everything = pages(
			api.friends.requests,
			{},
			{ onPage: (read) => onProgress?.(read * PAGE_LIMIT) },
		).then((entries) => {
			// Ignore all started the list over while this was loading.
			if (at !== version) {
				return null
			}

			if (!entries) {
				everything = null
				return null
			}

			loaded = readRequests(entries)
			remember(loaded)
			return loaded
		})
	}

	return everything.then(() => loaded?.filter((request) => !ended.has(request.userId)) ?? null)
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
		end(userId, accept ? "accepted" : "ignored")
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
