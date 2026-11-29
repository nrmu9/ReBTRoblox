import { backgroundScript } from "@/core/messaging"
import { onRobloxResponse } from "@/feat/robloxResponses"
import { SETTINGS } from "@/feat/settings"
import { postWithXsrf } from "@/feat/profile/social"
import { readJoinDates, readRequests, type FriendRequest } from "@/feat/profile/friendRequestFacts"
import { allPages, BATCH, chunks, cursorParam, postJson } from "@/rbx/requests"
import { xsrfFetch } from "@/rbx/RobloxApi"

const REQUESTS = "https://friends.roblox.com/v1/my/friends/requests"
const PAGE_LIMIT = 100
const INSIGHTS_BATCH = 50
// Roblox's own page has usually answered by then; past it, the card asks for itself.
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
		(json) => remember(readRequests(json)),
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
				forget(Number(button.closest(".avatar-card")?.id))
			}

			changed()
		},
		true,
	)
}

const forget = (userId: number) => {
	answered.add(userId)
	known.delete(userId)
}

export const findRequest = (userId: number): Promise<FriendRequest | null> =>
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

/** Every request, in Roblox's order; asked for once until one is answered elsewhere. */
export const loadAllRequests = (onProgress?: (count: number) => void): Promise<FriendRequest[] | null> => {
	if (!everything) {
		let pages = 0
		const loading = allPages(
			(cursor) => {
				onProgress?.(pages++ * PAGE_LIMIT)
				return `${REQUESTS}?limit=${PAGE_LIMIT}&sortOrder=Desc${cursorParam(cursor)}`
			},
			{ items: "data" },
		).then((entries) => {
			if (!entries) {
				everything = null
				return null
			}

			const requests = readRequests({ data: entries })
			remember(requests)
			return requests
		})

		everything = loading
	}

	return everything.then((requests) => requests?.filter((request) => !answered.has(request.userId)) ?? null)
}

const joinDates = new Map<number, number | null>()

/** When each account was made, from the same insights Roblox's own pages read. */
export const loadJoinDates = async (userIds: readonly number[]): Promise<ReadonlyMap<number, number>> => {
	const missing = userIds.filter((userId) => !joinDates.has(userId))

	for (const batch of chunks(missing, INSIGHTS_BATCH)) {
		const json = await postWithXsrf(
			"https://apis.roblox.com/profile-insights-api/v1/multiProfileInsights",
			{
				userIds: batch.map(String),
				rankingStrategy: "tc_info_boost",
			},
		)

		// A failed batch is asked for again next time rather than remembered as unknown.
		if (!json) {
			continue
		}

		const found = readJoinDates(json)

		for (const userId of batch) {
			joinDates.set(userId, found.get(userId) ?? null)
		}
	}

	const joined = new Map<number, number>()

	for (const userId of userIds) {
		const at = joinDates.get(userId)

		if (at) {
			joined.set(userId, at)
		}
	}

	return joined
}

export interface RequesterName {
	name: string
	displayName: string
	verified: boolean
}

const names = new Map<number, RequesterName | null>()

export const loadNames = async (userIds: readonly number[]): Promise<ReadonlyMap<number, RequesterName>> => {
	const missing = userIds.filter((userId) => !names.has(userId))

	for (const batch of chunks(missing, BATCH.users)) {
		const json = await postJson<{ data?: unknown }>("https://users.roblox.com/v1/users", {
			userIds: batch,
			excludeBannedUsers: false,
		})

		if (!json) {
			continue
		}

		for (const user of Array.isArray(json?.data) ? json.data : []) {
			if (Number.isSafeInteger(user?.id) && typeof user.name === "string") {
				names.set(user.id, {
					name: user.name,
					displayName: typeof user.displayName === "string" ? user.displayName : user.name,
					verified: user.hasVerifiedBadge === true,
				})
			}
		}

		for (const userId of batch) {
			if (!names.has(userId)) {
				names.set(userId, null)
			}
		}
	}

	const found = new Map<number, RequesterName>()

	for (const userId of userIds) {
		const name = names.get(userId)

		if (name) {
			found.set(userId, name)
		}
	}

	return found
}

export const answerRequest = async (userId: number, accept: boolean): Promise<boolean> => {
	const ok = await xsrfFetch(
		`https://friends.roblox.com/v1/users/${userId}/${accept ? "accept" : "decline"}-friend-request`,
		{ method: "POST", credentials: "include", xsrf: true },
	)
		.then((res) => res.ok)
		.catch(() => false)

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
