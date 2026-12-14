import { backgroundScript, injectScript } from "@/platform/messaging"
import { robloxFriendshipLiveEvent } from "@/platform/pageEvents"
import { onRobloxResponse } from "@/api/robloxResponses"
import { SETTINGS } from "@/platform/settings"
import { readRequests, type FriendRequest } from "@/features/profile/friendRequestFacts"
import { api, orNull, pages, succeeded } from "@/api"
import { readFriendRequests } from "@/api/endpoints/friends"
import { users } from "@/api/cache"
import { joinDates } from "@/features/profile/insights"
import { toUserId, type UserId } from "@/api/ids"

const REQUESTS = "https://friends.roblox.com/v1/my/friends/requests"
// Roblox's own page has usually answered by then. After that the card asks for itself.
const WAIT_FOR_PAGE = 4000

const known = new Map<number, FriendRequest>()
const listeners = new Set<() => void>()

/** How a request stopped being pending. */
export type RequestEnd = "accepted" | "ignored" | "ended"

const ended = new Map<number, RequestEnd>()

let everything: Promise<FriendRequest[] | null> | null = null
// What's loaded of the list in Roblox's order, with requests seen since added in.
let loaded: Map<number, FriendRequest> | null = null
let pagesRead = 0
let complete = false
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

const remember = (requests: readonly FriendRequest[]) => {
	for (const request of requests) {
		if (ended.has(request.userId)) {
			continue
		}

		known.set(request.userId, request)
		loaded?.set(request.userId, request)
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
				const pending = known.has(userId) || loaded?.has(userId)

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
				complete = false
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

const pendingOf = (requests: Map<number, FriendRequest>) => {
	const pending: FriendRequest[] = []
	requests.forEach((request) => !ended.has(request.userId) && pending.push(request))
	return pending
}

export interface LoadedRequests {
	requests: FriendRequest[]
	/** Pages of our own load, not counting Roblox's. */
	pagesRead: number
	complete: boolean
}

/** The pending requests loaded so far. Null before loading starts. */
export const requestsSoFar = (): LoadedRequests | null =>
	loaded && { requests: pendingOf(loaded), pagesRead, complete }

/** Every pending request in Roblox's order. Fetched once until Ignore all empties the list. */
export const loadAllRequests = (): Promise<FriendRequest[] | null> => {
	if (!everything) {
		const at = version
		loaded = new Map()
		pagesRead = 0
		complete = false
		everything = pages(
			api.friends.requests,
			{},
			{
				onItems: (items) => {
					if (at === version) {
						pagesRead++
						remember(readRequests(items))
					}
				},
			},
		).then((entries) => {
			// Ignore all started the list over while this was loading.
			if (at !== version) {
				return null
			}

			if (!entries) {
				everything = null
				loaded = null
				changed()
				return null
			}

			complete = true
			changed()
			return pendingOf(loaded ?? new Map())
		})
	}

	return everything
}

/** When each account was made, from the same insights Roblox's own pages read. */
export const loadJoinDates = joinDates

export interface RequesterName {
	name: string
	displayName: string
	verified: boolean
	plus?: boolean
	deleted?: boolean
}

const PROFILE_FIELDS = [
	"names.combinedName",
	"names.username",
	"isVerified",
	"isDeleted",
	"hasRobloxSubscription",
]
const PROFILES_AT_ONCE = 100
const profileNames = new Map<number, RequesterName>()

/** Names as Roblox's own cards show them, with its badges. */
export const loadProfileNames = async (
	userIds: readonly UserId[],
): Promise<ReadonlyMap<number, RequesterName>> => {
	const missing = [...new Set(userIds)].filter((userId) => !profileNames.has(userId))
	const asks: Promise<boolean>[] = []

	for (let at = 0; at < missing.length; at += PROFILES_AT_ONCE) {
		const ids = missing.slice(at, at + PROFILES_AT_ONCE)
		asks.push(
			orNull(api.profiles.details({ userIds: ids, fields: PROFILE_FIELDS })).then((found) => {
				for (const profile of found ?? []) {
					const name = profile.names.username

					if (name) {
						profileNames.set(profile.userId, {
							name,
							displayName: profile.names.combinedName ?? name,
							verified: profile.isVerified,
							plus: profile.hasRobloxSubscription,
							deleted: profile.isDeleted,
						})
					}
				}

				return found !== null
			}),
		)
	}

	// The users endpoint covers what this one couldn't answer.
	const failed = (await Promise.all(asks)).includes(false)
	const fallback = failed ? await loadNames(userIds.filter((userId) => !profileNames.has(userId))) : null
	const found = new Map<number, RequesterName>()

	for (const userId of userIds) {
		const name = profileNames.get(userId) ?? fallback?.get(userId)
		if (name) {
			found.set(userId, name)
		}
	}

	return found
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
