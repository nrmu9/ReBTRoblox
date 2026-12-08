import { isRecord } from "@/api/check"
import type { FriendAction } from "@/platform/messages"
import { delay } from "@/util"
import { readChicagoTime } from "@/util/date"
import { DAY } from "@/util/time"
import { friendDiff } from "@/features/activity/diff"
import { pruneReceived, requestStep, withFriendChange } from "@/features/activity/requestStep"
import { friendIdsOf } from "@/api/helpers"
import { bannedAmong, namesFor, removedBecause, userNames } from "@/features/activity/users"
import { queueUnfriendAlerts } from "@/features/activity/unfriendAlert"
import { announceChange, isFull, openDb } from "@/features/activity/store"
import type { PeopleEvent, PeopleKind, PeopleReason } from "@/features/activity/events"
import { deleteState, getState, setState, type Requests, type StateKey } from "@/features/activity/state"
import { api, orNull, pages } from "@/api"
import { toUserId, type UserId } from "@/api/ids"

const listKey = (userId: UserId) => `friends:${userId}` as const

// One at a time, as Roblox can send a pair of notifications for one unfriending.
let queue: Promise<unknown> = Promise.resolve()

const inOrder = <T>(task: () => Promise<T>): Promise<T> => {
	const run = queue.then(task)
	queue = run.catch(() => {})
	return run
}

/** `field` says who did it, when that is known. */
const log = async (
	userId: UserId,
	added: UserId[],
	removed: UserId[],
	exact: boolean,
	field?: PeopleReason | null,
) => {
	if (!added.length && !removed.length) {
		return
	}

	// Comes before the size check, as a full history stops the log but not the alert.
	const theirs = removed.filter((otherId) => !["unfriend", "block"].includes(recentOwn(otherId) ?? ""))

	await queueUnfriendAlerts(userId, theirs, field).catch((err) =>
		console.warn("[btr] could not queue unfriend alerts", err),
	)

	if (await isFull()) {
		return
	}

	const names = await userNames([...added, ...removed])
	// A ban or deletion takes them off every list, which matters more than who was thought to end it.
	const banned = removed.length && field !== "you" ? await bannedAmong(names, removed) : new Set<UserId>()
	const at = Date.now()
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const [kind, ids] of [
		["friendAdded", added],
		["friendRemoved", removed],
	] as const) {
		for (const otherId of ids) {
			const why =
				(kind === "friendRemoved" && field !== "you" && removedBecause(names, banned, otherId)) ||
				field
			const event: PeopleEvent = {
				userId,
				at,
				kind,
				otherId,
				...(exact ? { exact } : {}),
				...(why ? { field: why } : {}),
				...namesFor(names, otherId),
			}

			tx.store("events").add(event)
		}
	}

	await tx.committed()
	announceChange([userId])
}

/** How many more friends the list shows than last time, or null when there was no last time. */
const compareNow = async (userId: UserId, allIds: UserId[]): Promise<number | null> => {
	// Friends someone hides from their list come as -1.
	const friendIds = allIds.filter((id) => id > 0)
	const previous = await getState(listKey(userId))
	await setState(listKey(userId), friendIds)

	if (!previous) {
		return null
	}

	const { added, removed } = friendDiff(previous, friendIds)
	await log(userId, added, removed, false)
	return added.length - removed.length
}

// Each account now has its own. This key was shared by every account signed in before.
const LEGACY_REQUESTS_KEY = "requests" satisfies StateKey
const requestsKey = (ownUserId: UserId) => `requests:${ownUserId}` as const

const readRequests = async (ownUserId: UserId): Promise<Requests | undefined> =>
	(await getState(requestsKey(ownUserId))) ?? (await getState(LEGACY_REQUESTS_KEY))

const saveRequests = async (ownUserId: UserId, requests: Requests) => {
	await setState(requestsKey(ownUserId), requests)
	await deleteState(LEGACY_REQUESTS_KEY)
}

interface IncomingRequest {
	senderId: UserId
	sentAt: number
}

const REQUEST_PAGES = 5

/** `whole` when the list ended before the page limit. */
const incomingRequests = async (): Promise<{ requests: IncomingRequest[]; whole: boolean } | null> => {
	let read = 0
	const entries = await pages(
		api.friends.requests,
		{},
		{ maxPages: REQUEST_PAGES, onPage: (index) => (read = index + 1) },
	)

	if (!entries) {
		return null
	}

	return {
		whole: read < REQUEST_PAGES,
		requests: entries.map((entry) => ({
			senderId: entry.id,
			sentAt: readChicagoTime(entry.friendRequest.sentAt) ?? Date.now(),
		})),
	}
}

const logRequests = async (
	userId: UserId,
	entries: Array<{ kind: PeopleKind; otherId: UserId; at: number; field?: PeopleReason }>,
) => {
	if (!entries.length || (await isFull())) {
		return
	}

	const names = await userNames(entries.map((entry) => entry.otherId))
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const entry of entries) {
		const event: PeopleEvent = { userId, exact: true, ...entry, ...namesFor(names, entry.otherId) }
		tx.store("events").add(event)
	}

	await tx.committed()
	announceChange([userId])
}

/** Fixes the newest request in the last day when it was logged the wrong way round. */
const correctRequest = async (
	ownUserId: UserId,
	otherId: UserId,
	kind: "requestReceived" | "requestSent",
	at: number,
) => {
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")
	const events = tx.store("events")
	const recent = await events
		.index("user")
		.getAll(IDBKeyRange.bound([ownUserId, Date.now() - DAY], [ownUserId, Infinity]))
	const logged = recent
		.toReversed()
		.find(
			(event): event is PeopleEvent =>
				(event.kind === "requestReceived" || event.kind === "requestSent") &&
				event.otherId === otherId,
		)

	if (logged && logged.kind !== kind) {
		events.put({ ...logged, kind, at })
	}

	await tx.committed()
	announceChange([ownUserId])
}

const compareRequestsNow = async (ownUserId: UserId) => {
	const read = await incomingRequests()

	if (!read) {
		return
	}

	const incoming = read.requests
	const saved = await readRequests(ownUserId)
	const first = !saved
	const state: Requests = {
		pending:
			saved && read.whole
				? pruneReceived(
						saved.pending,
						incoming.map((r) => r.senderId),
					)
				: { ...saved?.pending },
	}
	const fresh = incoming.filter((request) => !state.pending[request.senderId])
	// Logged as sent though it is waiting for the user. A live event got there first.
	const mistaken = incoming.filter((request) => state.pending[request.senderId] === "sent")

	for (const request of incoming) {
		state.pending[request.senderId] = "received"
	}

	await saveRequests(ownUserId, state)

	for (const request of mistaken) {
		await correctRequest(ownUserId, request.senderId, "requestReceived", request.sentAt)
	}

	// Those already waiting when this starts are not news.
	if (!first) {
		await logRequests(
			ownUserId,
			fresh.map((request) => ({
				kind: "requestReceived",
				otherId: request.senderId,
				at: request.sentAt,
			})),
		)
	}
}

// Roblox's events don't say who ended something, and blocking ends both kinds.
const ownActions = new Map<number, { action: FriendAction; at: number }>()
let declinedAllAt = 0
const OWN_WINDOW = 2 * 60e3

export const noteOwnAction = (otherId: UserId, action: FriendAction): void => {
	for (const [id, own] of ownActions) {
		if (Date.now() - own.at >= OWN_WINDOW) {
			ownActions.delete(id)
		}
	}

	if (action === "declineAll") {
		declinedAllAt = Date.now()
	} else if (Number.isSafeInteger(otherId)) {
		ownActions.set(otherId, { action, at: Date.now() })
	}
}

const recentOwn = (otherId: UserId) => {
	const own = ownActions.get(otherId)
	return own && Date.now() - own.at < OWN_WINDOW ? own.action : null
}

/** Their profile offers Unblock if you blocked, and no About or Add Friend if they did. */
const blockBetween = async (otherId: UserId): Promise<"blockedYou" | "blockedByYou" | null> => {
	// The profile can lag the event that a block caused.
	await delay(1500)

	const json = await orNull(api.profiles.components({ userId: otherId, components: ["About", "Actions"] }))
	const actions = json?.components.Actions

	if (!actions) {
		return null
	}

	if (actions.contextual.includes("Unblock")) {
		return "blockedByYou"
	}

	if (!json.components.About && actions.buttons.some((button) => button.type === "CannotAddFriend")) {
		return "blockedYou"
	}

	return null
}

const endedBy = async (
	otherId: UserId,
	yours: FriendAction,
): Promise<Extract<PeopleReason, "you" | "blockedYou" | "blockedByYou"> | null> => {
	const own = recentOwn(otherId)

	if (own === yours) {
		return "you"
	}

	if (own === "block") {
		return "blockedByYou"
	}

	return await blockBetween(otherId)
}

const onRequestNow = async (ownUserId: UserId, otherId: UserId, type: string) => {
	const state: Requests = { pending: { ...(await readRequests(ownUserId))?.pending } }

	if (type === "FriendshipRequested") {
		const findIncoming = async () =>
			(await incomingRequests())?.requests.find((request) => request.senderId === otherId) ?? null

		// Add Friend can accept their request and Roblox's list can lag its event, so this asks again.
		let received = await findIncoming()

		if (recentOwn(otherId) !== "request") {
			for (const wait of [2000, 5000]) {
				if (received) {
					break
				}

				await delay(wait)
				received = await findIncoming()
			}
		}

		const direction = received ? "received" : "sent"
		const kind = received ? "requestReceived" : "requestSent"
		const at = received?.sentAt ?? Date.now()
		const before = state.pending[otherId]

		state.pending[otherId] = direction
		await saveRequests(ownUserId, state)

		const step = requestStep(before, direction)

		if (step === "log") {
			await logRequests(ownUserId, [{ kind, otherId, at }])
		} else if (step === "correct") {
			await correctRequest(ownUserId, otherId, kind, at)
		}
	} else {
		const direction = state.pending[otherId]
		delete state.pending[otherId]
		await saveRequests(ownUserId, state)

		const at = Date.now()
		const declinedAll = direction === "received" && at - declinedAllAt < OWN_WINDOW
		// The site cancels a sent request by unfriending.
		const own = declinedAll
			? "you"
			: await endedBy(otherId, direction === "sent" ? "unfriend" : "decline")
		// Roblox pushes the same event for a cancel and a decline, so one not seen here isn't put on either side.
		const field: PeopleReason | null =
			(own === "you" && direction === "sent" ? "canceled" : own) ??
			(direction === "sent" ? "them" : direction === "received" ? "ended" : null)

		await logRequests(ownUserId, [{ kind: "requestDeclined", otherId, at, ...(field ? { field } : {}) }])
	}
}

const onFriendshipNow = async (ownUserId: UserId, notification: unknown): Promise<void> => {
	const note = isRecord(notification) ? notification : {}
	const type = note["Type"]
	const added = type === "FriendshipCreated"
	const removed = type === "FriendshipDestroyed"
	const { UserId1, UserId2 } = isRecord(note["EventArgs"]) ? note["EventArgs"] : {}
	const other = UserId1 === ownUserId ? UserId2 : UserId2 === ownUserId ? UserId1 : null

	if (typeof other !== "number" || !Number.isSafeInteger(other)) {
		return
	}

	const otherId = toUserId(other)

	if (type === "FriendshipRequested" || type === "FriendshipDeclined") {
		await onRequestNow(ownUserId, otherId, type)
		return
	}

	if (!added && !removed) {
		return
	}

	// Which way the pending request went says who accepted.
	let field: PeopleReason | null = null

	if (added) {
		const state = await readRequests(ownUserId)
		const direction = state?.pending[otherId]

		if (state && direction) {
			field = direction === "received" ? "you" : "them"
			delete state.pending[otherId]
			await saveRequests(ownUserId, state)
		}
	}

	// The saved list follows, so the next comparison does not log it again.
	const saved = await getState(listKey(ownUserId))

	if (saved) {
		if (added === saved.includes(otherId)) {
			return
		}

		await setState(listKey(ownUserId), withFriendChange(saved, otherId, added))
	} else {
		// No saved list yet, so one is read now with this change already in it.
		const ids = await friendIdsOf(ownUserId)

		if (ids) {
			await setState(listKey(ownUserId), withFriendChange(ids, otherId, added))
		}
	}

	if (removed) {
		field = await endedBy(otherId, "unfriend")
	}

	await log(ownUserId, added ? [otherId] : [], removed ? [otherId] : [], true, field)
}

export const compareFriendList = (userId: UserId, friendIds: UserId[]): Promise<number | null> =>
	inOrder(() => compareNow(userId, friendIds))

export const onFriendshipChanged = (ownUserId: UserId, notification: unknown): Promise<void> =>
	inOrder(() => onFriendshipNow(ownUserId, notification))

export const compareRequests = (ownUserId: UserId): Promise<void> =>
	inOrder(() => compareRequestsNow(ownUserId))
