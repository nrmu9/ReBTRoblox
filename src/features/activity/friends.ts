import { isRecord } from "@/api/check"
import type { FriendAction } from "@/platform/messages"
import { delay } from "@/util"
import { readChicagoTime } from "@/util/date"
import { DAY } from "@/util/time"
import { countNotShown, friendDiff } from "@/features/activity/diff"
import { pruneReceived, requestStep, withFriendChange } from "@/features/activity/requestStep"
import { friendIdsOf, friendListHidden, inBatches, type FriendList } from "@/api/helpers"
import {
	friendsFromOthers,
	pastMatches,
	placeOnSteps,
	sortFriends,
	stepsAfter,
	stepsOf,
	type CountStep,
	type Placed,
} from "@/features/activity/matching"
import {
	bannedAmong,
	isGone,
	namesFor,
	removedBecause,
	userNames,
	type UserNames,
} from "@/features/activity/users"
import { queueUnfriendAlerts } from "@/features/activity/unfriendAlert"
import { changeEvents, sinceLook, writeLog, type AlongWith } from "@/features/activity/write"
import { announceChange, getEvents, isFull, openDb } from "@/features/activity/store"
import type { ActivityEvent, PeopleEvent, PeopleKind, PeopleReason } from "@/features/activity/events"
import {
	deleteState,
	getState,
	setState,
	stateOf,
	type ActivityState,
	type FriendsRead,
	type Requests,
	type StateKey,
} from "@/features/activity/state"
import { api, orNull, pages } from "@/api"
import { toUserId, type UserId } from "@/api/ids"

const listKey = (userId: UserId) => `friends:${userId}` as const
const readKey = (userId: UserId) => `friendsRead:${userId}` as const

const listStates = (userId: UserId, ids: UserId[], read: FriendsRead | undefined): Partial<ActivityState> => {
	const states: Partial<ActivityState> = {}
	states[listKey(userId)] = ids

	if (read) {
		states[readKey(userId)] = read
	}

	return states
}

// One at a time, as Roblox can send a pair of notifications for one unfriending.
let queue: Promise<unknown> = Promise.resolve()

const inOrder = <T>(task: () => Promise<T>): Promise<T> => {
	const run = queue.then(task)
	queue = run.catch(() => {})
	return run
}

interface PersonChange extends Partial<Placed> {
	kind: Extract<PeopleKind, "friendAdded" | "friendRemoved" | "friendHidden" | "friendShown">
	otherId: UserId
	field?: PeopleReason | null | undefined
}

interface Recorded {
	exact?: boolean
	names?: UserNames
	/** Count changes these people were. */
	steps?: readonly CountStep[]
	/** Count changes nobody could be named for. */
	counts?: ActivityEvent[]
	states?: Partial<ActivityState>
	forget?: StateKey[]
}

const DROPS: readonly PeopleKind[] = ["friendRemoved", "friendHidden"]

const record = async (userId: UserId, changes: PersonChange[], also: Recorded = {}): Promise<void> => {
	const { states = {}, forget = [] } = also

	// Nothing would be logged, so nobody needs a name.
	if (await isFull()) {
		await writeLog([], { states, forget })
		return
	}

	const names = also.names ?? (await userNames(changes.map((change) => change.otherId)))
	// A ban or deletion matters more than who was thought to end it.
	const drops = changes.filter((change) => DROPS.includes(change.kind) && change.field !== "you")
	const banned = drops.length
		? await bannedAmong(
				names,
				drops.map((change) => change.otherId),
			)
		: new Set<UserId>()
	const now = Date.now()

	const found = changes.map(({ kind, otherId, field, at = now, from, workedOut }): PeopleEvent => {
		const why =
			(DROPS.includes(kind) && field !== "you" && removedBecause(names, banned, otherId)) || field

		return {
			userId,
			at,
			kind,
			otherId,
			...(also.exact ? { exact: true } : {}),
			...(why ? { field: why } : {}),
			...(workedOut ? { workedOut } : {}),
			...(from === undefined ? {} : { from }),
			...namesFor(names, otherId),
		}
	})

	await writeLog([...found, ...(also.counts ?? [])], {
		states,
		forget,
		named: (also.steps ?? []).flatMap((step) => step.id ?? []),
	})
}

const alertLost = async (userId: UserId, lost: readonly UserId[], field?: PeopleReason | null) => {
	const theirs = lost.filter((otherId) => !["unfriend", "block"].includes(recentOwn(otherId) ?? ""))

	await queueUnfriendAlerts(userId, theirs, field).catch((err) =>
		console.warn("[btr] could not queue unfriend alerts", err),
	)
}

const people = (
	kind: PersonChange["kind"],
	ids: readonly UserId[],
	more: Omit<PersonChange, "kind" | "otherId"> = {},
): PersonChange[] => ids.map((otherId) => ({ kind, otherId, ...more }))

const STATUS_BATCH = 50
const MOST_ASKED = 10

/** Of friends missing from a list, those most likely listed as -1 rather than gone. */
const likelyHidden = async (userId: UserId, isOwn: boolean, ids: UserId[]): Promise<UserId[]> => {
	if (isOwn) {
		const found = await inBatches(ids, STATUS_BATCH, (batch) =>
			orNull(api.friends.statuses({ userId, userIds: batch })),
		)
		return found.filter((entry) => entry.status === "Friends").map((entry) => entry.id)
	}

	if (ids.length > MOST_ASKED) {
		return []
	}

	const hidden: UserId[] = []

	for (const id of ids) {
		if (await friendListHidden(id)) {
			hidden.push(id)
		}
	}

	return hidden
}

/** When the list was hidden, for one saved before the time it was read was kept. */
const hiddenSince = (events: readonly ActivityEvent[]): number | undefined =>
	events.find((event) => event.kind === "profileChanged" && event.field === "friendsHidden" && event.after)
		?.at

const countStepsSince = async (userId: UserId, read: FriendsRead | undefined): Promise<CountStep[]> => {
	if (read) {
		return read.count === undefined
			? []
			: stepsAfter(await getEvents(userId, ["profileChanged"], read.at), "friends", {
					at: read.at,
					count: read.count,
				})
	}

	if ((await getState(`friendsHidden:${userId}`)) !== true) {
		return []
	}

	const events = await getEvents(userId, ["profileChanged"])
	const at = hiddenSince(events)
	return at === undefined ? [] : stepsOf(events, "friends").filter((step) => step.at >= at)
}

export interface FriendCheck {
	list: FriendList
	isOwn: boolean
	/** The friend count last time and now, when known. */
	before: number | undefined
	total: number | null
	/** Set when the last check was hours ago. */
	since?: { from?: number }
	/** How often the list is normally read. */
	every?: number
}

const compareNow = async (userId: UserId, check: FriendCheck): Promise<void> => {
	const { isOwn, before, total, since = {}, every } = check
	const { ids: friendIds, blanks } = check.list
	const [previous, read] = await Promise.all([getState(listKey(userId)), getState(readKey(userId))])
	const at = Date.now()
	const nowRead = (hidden: UserId[], live = 0): FriendsRead => ({
		at,
		blanks,
		hidden,
		...(total === null ? { live } : { count: total }),
	})

	const countStates = total === null ? {} : stateOf(`friendsCount:${userId}`, total)
	const countEvents = (shown: number | null) =>
		before !== undefined && total !== null && countNotShown(before, total, shown)
			? changeEvents(userId, at, [{ field: "friends", before, after: total }], since)
			: []

	if (!previous) {
		await writeLog(countEvents(null), {
			states: { ...listStates(userId, friendIds, nowRead([])), ...countStates },
		})
		return
	}

	const past = await countStepsSince(userId, read)
	const countThen = read?.count ?? past[0]?.before ?? before
	const { added, removed } = friendDiff(previous, friendIds)
	const names = added.length || removed.length ? await userNames([...added, ...removed]) : new Map()

	const changes = await sortFriends({
		was: previous,
		now: friendIds,
		// Lists saved by older versions left the -1 entries out, but the count had them.
		blanksWas: read?.blanks ?? (countThen === undefined ? 0 : Math.max(0, countThen - previous.length)),
		blanksNow: blanks,
		hidden: read?.hidden ?? [],
		isGone: (id) => isGone(names, id),
		likelyHidden: (missing) => likelyHidden(userId, isOwn, missing),
	})

	const steps: CountStep[] =
		before !== undefined && total !== null && before !== total
			? [...past, { at, before, after: total, ...since }]
			: past
	const placed =
		past.length && changes.settled
			? placeOnSteps(steps, changes.joined.length, changes.left.length)
			: null

	if (isOwn) {
		await alertLost(userId, changes.left)
	}

	const shown = changes.joined.length - changes.left.length + (read?.live ?? 0)
	// Changes already logged as counts were not in this check.
	const shownNow = shown - past.reduce((sum, step) => sum + step.after - step.before, 0)
	const unread = sinceLook(read?.at, at, every)

	await record(
		userId,
		[
			...people("friendAdded", changes.joined, placed?.joined ?? unread),
			...people("friendRemoved", changes.left, placed?.left ?? unread),
			...people("friendHidden", changes.hid, unread),
			...people("friendShown", changes.shown, unread),
			...people("friendShown", changes.unsureJoined, { field: "unsure", ...unread }),
			...people("friendRemoved", changes.unsureLeft, { field: "unsure", ...unread }),
		],
		{
			...(placed ? { steps: past } : {}),
			names,
			counts: countEvents(shownNow),
			states: { ...listStates(userId, friendIds, nowRead(changes.hidden, shown)), ...countStates },
		},
	)
}

/** Someone else tracked can have lost or added them, which names them while the list still won't load. */
const nameFromOthersNow = async (userId: UserId, total: number): Promise<void> => {
	const [saved, read] = await Promise.all([getState(listKey(userId)), getState(readKey(userId))])

	if (!saved || !read) {
		return
	}

	const steps = await countStepsSince(userId, read)

	if (!steps.length || steps.at(-1)?.after !== total) {
		return
	}

	const db = await openDb()
	const about = await db.transaction("events").store("events").index("other").getAll(userId)
	const { joined, left } = friendsFromOthers(about, saved, read.at)
	const placed = placeOnSteps(steps, joined.length, left.length)

	if (!placed) {
		return
	}

	const joinedIds = joined.map(toUserId)
	const leftIds = left.map(toUserId)

	await record(
		userId,
		[
			...people("friendAdded", joinedIds, placed.joined),
			...people("friendRemoved", leftIds, placed.left),
		],
		{
			steps,
			states: listStates(userId, [...saved.filter((id) => !leftIds.includes(id)), ...joinedIds], {
				...read,
				at: Date.now(),
				count: total,
			}),
		},
	)
}

// Each account now has its own. This key was shared by every account signed in before.
const LEGACY_REQUESTS_KEY = "requests" satisfies StateKey
const requestsKey = (ownUserId: UserId) => `requests:${ownUserId}` as const

const readRequests = async (ownUserId: UserId): Promise<Requests | undefined> =>
	(await getState(requestsKey(ownUserId))) ?? (await getState(LEGACY_REQUESTS_KEY))

const requestsSaved = (ownUserId: UserId, requests: Requests): AlongWith => ({
	states: stateOf(requestsKey(ownUserId), requests),
	forget: [LEGACY_REQUESTS_KEY],
})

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
	also: AlongWith,
) => {
	const logged = (await isFull()) ? [] : entries
	const names = await userNames(logged.map((entry) => entry.otherId))

	const eventOf = (entry: (typeof entries)[number]): PeopleEvent => ({
		userId,
		exact: true,
		...entry,
		...namesFor(names, entry.otherId),
	})

	await writeLog(logged.map(eventOf), also)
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
	const me = await orNull(api.users.authenticated())

	// The requests are those of whoever is signed in, which can have changed since `ownUserId` was read.
	if (me?.id !== ownUserId) {
		if (me?.id) {
			await deleteState("watchOwnUser")
		}

		return
	}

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

	for (const request of mistaken) {
		await correctRequest(ownUserId, request.senderId, "requestReceived", request.sentAt)
	}

	// Those already waiting when this starts are not news.
	await logRequests(
		ownUserId,
		(first ? [] : fresh).map((request) => ({
			kind: "requestReceived",
			otherId: request.senderId,
			at: request.sentAt,
		})),
		requestsSaved(ownUserId, state),
	)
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

		const step = requestStep(before, direction)

		if (step === "correct") {
			await correctRequest(ownUserId, otherId, kind, at)
		}

		await logRequests(
			ownUserId,
			step === "log" ? [{ kind, otherId, at }] : [],
			requestsSaved(ownUserId, state),
		)
	} else {
		const direction = state.pending[otherId]
		delete state.pending[otherId]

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

		await logRequests(
			ownUserId,
			[{ kind: "requestDeclined", otherId, at, ...(field ? { field } : {}) }],
			requestsSaved(ownUserId, state),
		)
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
	let states: Partial<ActivityState> = {}
	const forget: StateKey[] = []

	if (added) {
		const state = await readRequests(ownUserId)
		const direction = state?.pending[otherId]

		if (state && direction) {
			field = direction === "received" ? "you" : "them"
			delete state.pending[otherId]
			states = stateOf(requestsKey(ownUserId), state)
			forget.push(LEGACY_REQUESTS_KEY)
		}
	}

	// The saved list follows, so the next comparison does not log it again.
	const [saved, read] = await Promise.all([getState(listKey(ownUserId)), getState(readKey(ownUserId))])

	if (saved) {
		// Someone listed as -1 is a friend the saved list doesn't have.
		const wasHidden = !!read?.hidden.includes(otherId)

		if (added === (saved.includes(otherId) || wasHidden)) {
			await writeLog([], { states, forget })
			return
		}

		const nowRead: FriendsRead | undefined = read && {
			...read,
			live: (read.live ?? 0) + (added ? 1 : -1),
			...(wasHidden
				? {
						blanks: Math.max(0, read.blanks - 1),
						hidden: read.hidden.filter((id) => id !== otherId),
					}
				: {}),
		}

		states = { ...states, ...listStates(ownUserId, withFriendChange(saved, otherId, added), nowRead) }
	} else {
		// No saved list yet, so one is read now with this change already in it.
		const ids = await friendIdsOf(ownUserId)

		if (ids) {
			states = {
				...states,
				...listStates(ownUserId, withFriendChange(ids, otherId, added), undefined),
			}
		}
	}

	if (removed) {
		field = await endedBy(otherId, "unfriend")
		await alertLost(ownUserId, [otherId], field)
	}

	await record(ownUserId, people(added ? "friendAdded" : "friendRemoved", [otherId], { field }), {
		exact: true,
		states,
		forget,
	})
}

export const compareFriendList = (userId: UserId, check: FriendCheck): Promise<void> =>
	inOrder(() => compareNow(userId, check))

/** For a list that won't load. `total` is the friend count now. */
export const nameFromOthers = (userId: UserId, total: number): Promise<void> =>
	inOrder(() => nameFromOthersNow(userId, total))

export const onFriendshipChanged = (ownUserId: UserId, notification: unknown): Promise<void> =>
	inOrder(() => onFriendshipNow(ownUserId, notification))

const NAMED_KINDS = ["friendAdded", "friendRemoved", "profileChanged"] as const

/** Once, for lists hidden and shown again before this was worked out as it happened. */
export const namePastFriends = (userIds: readonly UserId[]): Promise<void> =>
	inOrder(async () => {
		if (await getState("pastFriendsNamed")) {
			return
		}

		for (const userId of userIds) {
			const matches = pastMatches(await getEvents(userId, NAMED_KINDS))

			if (!matches.length) {
				continue
			}

			const db = await openDb()
			const tx = db.transaction("events", "readwrite")
			const events = tx.store("events")

			const change = async (id: number, values: { named: true } | Placed) => {
				const stored = await events.getStored(id)

				if (isRecord(stored)) {
					events.putStored({ ...stored, ...values })
				}
			}

			const changed = matches.flatMap((match) =>
				match.steps
					.map((id) => change(id, { named: true }))
					.concat(match.people.map(({ id, ...placed }) => change(id, placed))),
			)

			await Promise.all([...changed, tx.committed()])
			announceChange([userId])
		}

		await setState("pastFriendsNamed", true)
	})

export const compareRequests = (ownUserId: UserId): Promise<void> =>
	inOrder(() => compareRequestsNow(ownUserId))
