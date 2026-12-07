import { isRecord } from "@/api/check"
import { storage } from "@/platform/extensionStorage"
import type { Responder } from "@/platform/messages"
import { contentScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { must } from "@/util"
import {
	averageJson,
	estimateBytes,
	FALLBACK_JSON,
	INDEXES,
	levelOf,
	mayRecord,
	type Limits,
	type Sizes,
} from "@/features/activity/budget"

// IndexedDB, as extension storage caps out at a few megabytes in Chrome.

export interface PresenceRecord {
	id?: number
	userId: number
	/** 0 offline, 1 on the website, 2 in an experience, 3 in Studio. */
	type: number
	/** When this state was first and last seen, epoch ms. */
	from: number
	to: number
	/** The start is when it happened rather than when it was noticed. */
	exact?: boolean
	/** Experience or Studio place name. */
	location?: string
	placeId?: number
	/** The place inside the game, when not its start place. */
	subplaceId?: number
	/** The server, which is how playing together is found. */
	gameId?: string
	/** How many of the watcher's own checks saw it, for people whose status is only known from those. */
	checks?: number
}

export interface AvatarItem {
	id: number
	name: string
}

export interface ActivityEvent {
	id?: number
	/** Whose friends list or profile it is. */
	userId: number
	at: number
	/** Seen as it happened, rather than found by comparing lists later. */
	exact?: boolean
	kind:
		| "friendAdded"
		| "friendRemoved"
		| "followerAdded"
		| "followerRemoved"
		| "followingAdded"
		| "followingRemoved"
		| "requestReceived"
		| "requestSent"
		| "requestDeclined"
		| "profileChanged"
		| "sample"
		| "gameUpdated"
		| "shoutChanged"
		| "groupGameAdded"
	/** The friend or follower added or removed, and their names at the time. */
	otherId?: number
	name?: string
	displayName?: string
	/** Roblox no longer has the other account. */
	gone?: true
	field?: string
	before?: unknown
	after?: unknown
	/** For an avatar change, the items put on and taken off. */
	items?: { added: AvatarItem[]; removed: AvatarItem[] }
}

const DB_NAME = "rebtroblox-activity"

let dbPromise: Promise<IDBDatabase> | null = null

export const openDb = (): Promise<IDBDatabase> =>
	(dbPromise ??= new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 5)

		req.onupgradeneeded = (ev) => {
			const db = req.result

			if (ev.oldVersion < 1) {
				const presence = db.createObjectStore("presence", { keyPath: "id", autoIncrement: true })
				presence.createIndex("user", ["userId", "from"])
				presence.createIndex("to", "to")

				const events = db.createObjectStore("events", { keyPath: "id", autoIncrement: true })
				events.createIndex("user", ["userId", "at"])
				events.createIndex("at", "at")

				// Snapshots compared against to find changes: friend lists, profiles.
				db.createObjectStore("state")
			}

			if (ev.oldVersion < 2) {
				// Who else was in a server, for playing together.
				must(req.transaction, "upgrade").objectStore("presence").createIndex("game", "gameId")
			}

			if (ev.oldVersion < 3) {
				// Who an event is about, so a name seen once outlives the account.
				must(req.transaction, "upgrade").objectStore("events").createIndex("other", "otherId")
			}

			if (ev.oldVersion < 4) {
				// The newest events are found without stepping over samples, which far outnumber them.
				must(req.transaction, "upgrade").objectStore("events").createIndex("kind", ["kind", "at"])
			}

			if (ev.oldVersion < 5) {
				// One kind of someone's events, without reading every sample they have.
				must(req.transaction, "upgrade")
					.objectStore("events")
					.createIndex("userKind", ["userId", "kind", "at"])
			}
		}

		req.onsuccess = () => resolve(req.result)
		req.onerror = () => {
			dbPromise = null
			reject(req.error)
		}
	}))

export const done = <T>(req: IDBRequest<T>): Promise<T> =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error)
	})

export const committed = (tx: IDBTransaction): Promise<void> =>
	new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve()
		tx.onerror = () => reject(tx.error)
		tx.onabort = () => reject(tx.error)
	})

export const userRange = (userId: number) => IDBKeyRange.bound([userId, -Infinity], [userId, Infinity])

export const getState = async <T>(key: string): Promise<T | undefined> => {
	const db = await openDb()
	return done(db.transaction("state").objectStore("state").get(key))
}

export const setState = (key: string, value: unknown): Promise<void> => setStates({ [key]: value })

/** In one transaction, so none is saved without the others. */
export const setStates = async (values: Record<string, unknown>): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("state", "readwrite")

	for (const [key, value] of Object.entries(values)) {
		tx.objectStore("state").put(value, key)
	}

	await committed(tx)
}

export const deleteState = async (key: string): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("state", "readwrite")
	tx.objectStore("state").delete(key)
	await committed(tx)
}

const MB = 1024 * 1024

export interface ActivityUsage {
	/** Presence and events but tracked counts. */
	bytes: number
	/** 0 for no limit. */
	limitBytes: number
	presence: number
	events: number
	oldest: number | null
	/** Tracked games' and communities' counts, which have a limit of their own. */
	sampleBytes: number
	sampleLimitBytes: number
	samples: number
}

const limits: Limits = { activity: 250 * MB, samples: 100 * MB }

interface Measured extends Sizes {
	presence: number
	events: number
	sampleCount: number
}

let cachedSizes: { sizes: Measured; at: number } | null = null

export const setLimits = (activityMegabytes: number, sampleMegabytes: number): void => {
	limits.activity = activityMegabytes > 0 ? activityMegabytes * MB : 0
	limits.samples = sampleMegabytes > 0 ? sampleMegabytes * MB : 0
}

const samplesRange = () => IDBKeyRange.bound(["sample", -Infinity], ["sample", Infinity])
const MEASURED = 100

const newest = (source: IDBObjectStore | IDBIndex, range: IDBKeyRange | null, keep = (_: unknown) => true) =>
	new Promise<unknown[]>((resolve, reject) => {
		const found: unknown[] = []
		let read = 0
		const req = source.openCursor(range, "prev")

		req.onerror = () => reject(req.error)
		req.onsuccess = () => {
			const cursor = req.result

			if (!cursor || found.length >= MEASURED || read++ >= MEASURED * 20) {
				resolve(found)
				return
			}

			if (keep(cursor.value)) {
				found.push(cursor.value)
			}

			cursor.continue()
		}
	})

// Cached, as counting isn't free.
const measure = async (fresh = false) => {
	if (!fresh && cachedSizes && Date.now() - cachedSizes.at < 60e3) {
		return cachedSizes.sizes
	}

	const db = await openDb()
	const tx = db.transaction(["presence", "events"])
	const presence = tx.objectStore("presence")
	const events = tx.objectStore("events")
	const [presenceCount, eventCount, sampleCount, presenceSeen, eventSeen, sampleSeen] = await Promise.all([
		done(presence.count()),
		done(events.count()),
		done(events.index("kind").count(samplesRange())),
		newest(presence, null),
		newest(events, null, (event) => (event as ActivityEvent).kind !== "sample"),
		newest(events.index("kind"), samplesRange()),
	])

	const sizes: Measured = {
		activity:
			estimateBytes(
				presenceCount,
				averageJson(presenceSeen, FALLBACK_JSON.presence),
				INDEXES.presence,
			) +
			estimateBytes(
				eventCount - sampleCount,
				averageJson(eventSeen, FALLBACK_JSON.events),
				INDEXES.events,
			),
		samples: estimateBytes(sampleCount, averageJson(sampleSeen, FALLBACK_JSON.samples), INDEXES.samples),
		presence: presenceCount,
		events: eventCount,
		sampleCount,
	}

	cachedSizes = { sizes, at: Date.now() }
	return sizes
}

/** Past the limit no presence or events are recorded, until the user clears some or raises it. */
export const isFull = async (): Promise<boolean> => !mayRecord("activity", await measure(), limits)

/** Tracked counts stop at their own limit, which nothing else waits on. */
export const isSamplesFull = async (): Promise<boolean> => !mayRecord("sample", await measure(), limits)

export const getUsage = async (): Promise<ActivityUsage> => {
	const db = await openDb()
	const first = await done(db.transaction("presence").objectStore("presence").index("to").openCursor())
	const sizes = await measure(true)

	return {
		bytes: sizes.activity,
		limitBytes: limits.activity,
		presence: sizes.presence,
		events: sizes.events,
		oldest: first?.value.to ?? null,
		sampleBytes: sizes.samples,
		sampleLimitBytes: limits.samples,
		samples: sizes.sampleCount,
	}
}

/**
 * What changed for whom. "extend" only pushed someone's current presence later, which a page can show
 * without reading anything again; "presence" changed their history otherwise.
 */
export type ChangeKind = "extend" | "presence" | "events" | "all"

export interface ActivityChange {
	/** Everyone changed, or null for everyone. */
	users: number[] | null
	at: number
	presence?: number[]
	extended?: number[]
	events?: number[]
}

export interface UserChange {
	presence: "none" | "extend" | "full"
	events: boolean
}

type Pending = Map<number, UserChange>

/** Adds a change to those waiting to be announced, the bigger one winning. */
export const addChange = (pending: Pending, userIds: Iterable<number>, kind: ChangeKind): void => {
	for (const userId of userIds) {
		const entry = pending.get(userId) ?? { presence: "none", events: false }

		if (kind === "events" || kind === "all") {
			entry.events = true
		}

		if (kind === "presence" || kind === "all") {
			entry.presence = "full"
		} else if (kind === "extend" && entry.presence === "none") {
			entry.presence = "extend"
		}

		pending.set(userId, entry)
	}
}

export const changeOf = (pending: Pending | null, at: number): ActivityChange => {
	if (!pending) {
		return { users: null, at }
	}

	const ids = (test: (change: UserChange) => boolean) =>
		[...pending].filter(([, change]) => test(change)).map(([userId]) => userId)

	return {
		users: [...pending.keys()],
		at,
		presence: ids((change) => change.presence === "full"),
		extended: ids((change) => change.presence === "extend"),
		events: ids((change) => change.events),
	}
}

/** What changed for this person, or null if nothing did. */
export const changeFor = (change: ActivityChange, userId: number): UserChange | null => {
	if (change.users === null) {
		return { presence: "full", events: true }
	}

	if (!change.users.includes(userId)) {
		return null
	}

	// Written by a version that didn't say what changed.
	if (!change.presence && !change.extended && !change.events) {
		return { presence: "full", events: true }
	}

	return {
		presence: change.presence?.includes(userId)
			? "full"
			: change.extended?.includes(userId)
				? "extend"
				: "none",
		events: !!change.events?.includes(userId),
	}
}

// Merged for a second, as every change is sent to every open tab.
const ANNOUNCE_AFTER = 1000
let pending: Pending | null = new Map()
let announceTimer: ReturnType<typeof setTimeout> | undefined

/** Null means everyone's changed. */
export const announceChange = (userIds: Iterable<number> | null, kind: ChangeKind = "events"): void => {
	if (userIds === null) {
		pending = null
	} else if (pending) {
		addChange(pending, userIds, kind)
	}

	announceTimer ??= setTimeout(() => {
		announceTimer = undefined
		const change = changeOf(pending, Date.now())
		pending = new Map()
		void storage.set("activityChanged", change)
	}, ANNOUNCE_AFTER)
}

export const clearActivity = async (before?: number): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction(["presence", "events", "state"], "readwrite")

	if (before === undefined) {
		tx.objectStore("presence").clear()
		tx.objectStore("events").clear()
		// The friend lists and profiles stay, so changes keep being noticed.
	} else {
		const range = IDBKeyRange.upperBound(before, true)
		tx.objectStore("presence").index("to").openCursor(range).onsuccess = function () {
			const cursor = this.result
			if (cursor) {
				cursor.delete()
				cursor.continue()
			}
		}
		tx.objectStore("events").index("at").openCursor(range).onsuccess = function () {
			const cursor = this.result
			if (cursor) {
				cursor.delete()
				cursor.continue()
			}
		}
	}

	await committed(tx)
	cachedSizes = null
	generation++
	announceChange(null)
}

/** Bumped whenever records are taken away or put in among older ones, so caches of old records start over. */
export let generation = 0

export const clearUser = async (userId: number): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction(["presence", "events"], "readwrite")

	for (const name of ["presence", "events"]) {
		tx.objectStore(name).index("user").openCursor(userRange(userId)).onsuccess = function () {
			const cursor = this.result
			if (cursor) {
				cursor.delete()
				cursor.continue()
			}
		}
	}

	await committed(tx)
	cachedSizes = null
	generation++
	announceChange([userId], "all")
}

/** Newest first. */
export const getEvents = async (
	userId: number,
	kinds?: string[],
	since = -Infinity,
): Promise<ActivityEvent[]> => {
	const db = await openDb()
	const store = db.transaction("events").objectStore("events")

	if (!kinds) {
		const events: ActivityEvent[] = await done(
			store.index("user").getAll(IDBKeyRange.bound([userId, since], [userId, Infinity])),
		)
		return events.toReversed()
	}

	const index = store.index("userKind")
	const lists = await Promise.all(
		[...new Set(kinds)].map((kind): Promise<ActivityEvent[]> =>
			done(index.getAll(IDBKeyRange.bound([userId, kind, since], [userId, kind, Infinity]))),
		),
	)

	return newestFirst(lists.flat())
}

export const newestFirst = (events: ActivityEvent[]): ActivityEvent[] =>
	events.toSorted((a, b) => b.at - a.at || (b.id ?? 0) - (a.id ?? 0))

export interface FoundName {
	id: number
	name: string
	displayName: string
}

/** Found since an event was logged, by event id. */
export interface EventNames {
	id: number
	name?: string
	displayName?: string
	gone?: true
}

/** Names found since for events logged without them, and accounts found gone; events that have names keep theirs. */
export const fillNames = async (found: readonly EventNames[]): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")
	const events = tx.objectStore("events")

	for (const { id, name, displayName, gone } of found) {
		const named = typeof name === "string" && typeof displayName === "string"

		if (!Number.isSafeInteger(id) || (!named && gone !== true)) {
			continue
		}

		const read = events.get(id)

		read.onsuccess = () => {
			const event = read.result as ActivityEvent | undefined

			if (event?.otherId && ((named && !event.name) || (gone === true && !event.gone))) {
				events.put({
					...event,
					...(named && !event.name ? { name, displayName } : {}),
					...(gone === true ? { gone } : {}),
				})
			}
		}
	}

	await committed(tx)
}

/** The newest events but samples, before one at `before` with id `beforeId`. */
export const getRecentEvents = async (before = Infinity, beforeId = Infinity, limit = 30) => {
	const db = await openDb()
	const index = db.transaction("events").objectStore("events").index("kind")

	const newestOf = (kind: string) =>
		new Promise<ActivityEvent[]>((resolve, reject) => {
			const found: ActivityEvent[] = []
			const req = index.openCursor(IDBKeyRange.bound([kind, -Infinity], [kind, before]), "prev")

			req.onerror = () => reject(req.error)
			req.onsuccess = () => {
				const cursor = req.result

				if (!cursor || found.length >= limit) {
					resolve(found)
					return
				}

				const event = cursor.value as ActivityEvent & { id: number }

				if (!(event.at === before && event.id >= beforeId)) {
					found.push(event)
				}

				cursor.continue()
			}
		})

	const kinds = [...EVENT_KINDS].filter((kind) => kind !== "sample")
	const found = (await Promise.all(kinds.map(newestOf))).flat()
	return found.toSorted((a, b) => b.at - a.at || (b.id ?? 0) - (a.id ?? 0)).slice(0, limit)
}

/** Paged, as one message holding all of it can pass the browser's message size limit. */
export const exportPage = async (store: "presence" | "events", after: number, limit: number) => {
	const db = await openDb()
	return done(db.transaction(store).objectStore(store).getAll(IDBKeyRange.lowerBound(after, true), limit))
}

const EVENT_KINDS = new Set<string>([
	"friendAdded",
	"friendRemoved",
	"followerAdded",
	"followerRemoved",
	"followingAdded",
	"followingRemoved",
	"requestReceived",
	"requestSent",
	"requestDeclined",
	"profileChanged",
	"sample",
	"gameUpdated",
	"shoutChanged",
	"groupGameAdded",
])

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

const isInteger = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value)

const cleanPresence = (json: unknown): PresenceRecord | null => {
	const record = isRecord(json) ? json : {}
	const { userId, type, from, to, placeId, subplaceId, location, gameId } = record

	if (
		!isInteger(userId) ||
		!(type === 0 || type === 1 || type === 2 || type === 3) ||
		!isTime(from) ||
		!isTime(to) ||
		to < from
	) {
		return null
	}

	return {
		userId,
		type,
		from,
		to,
		...(record["exact"] === true ? { exact: true } : {}),
		...(typeof location === "string" ? { location } : {}),
		...(isInteger(placeId) ? { placeId } : {}),
		...(isInteger(subplaceId) ? { subplaceId } : {}),
		...(typeof gameId === "string" ? { gameId } : {}),
	}
}

const cleanEvent = (json: unknown): ActivityEvent | null => {
	const record = isRecord(json) ? json : {}
	const kind = record["kind"]

	if (
		!isInteger(record["userId"]) ||
		!isTime(record["at"]) ||
		typeof kind !== "string" ||
		!EVENT_KINDS.has(kind)
	) {
		return null
	}

	// Checked as far as the log reads it; the rest is kept as exported.
	const { id: _id, ...event } = record
	return event as unknown as ActivityEvent
}

const eventKey = (event: ActivityEvent) =>
	JSON.stringify([event.at, event.kind, event.field ?? null, event.otherId ?? null])

/** Read once per person per import, so a file in many pages reads no one twice. */
const importSeen = new Map<string, { id: string; byUser: Map<number, PresenceRecord[] | Set<string>> }>()

const seenFor = async (importId: string, store: "presence" | "events", userId: number) => {
	let entry = importSeen.get(store)

	if (entry?.id !== importId) {
		entry = { id: importId, byUser: new Map() }
		importSeen.set(store, entry)
	}

	let seen = entry.byUser.get(userId)

	if (!seen) {
		const db = await openDb()
		const records = await done(
			db.transaction(store).objectStore(store).index("user").getAll(userRange(userId)),
		)

		seen =
			store === "presence"
				? (records as PresenceRecord[]).toSorted((a, b) => a.from - b.from)
				: new Set((records as ActivityEvent[]).map(eventKey))

		entry.byUser.set(userId, seen)
	}

	return seen
}

/** Whether `record` covers any time already in `sorted`, which never overlap each other, and where it goes. */
export const placeIn = (
	sorted: readonly PresenceRecord[],
	record: PresenceRecord,
): { overlaps: boolean; at: number } => {
	let low = 0
	let high = sorted.length

	// The first one starting at or after the record ends.
	while (low < high) {
		const mid = (low + high) >> 1
		if (must(sorted[mid], "record").from < record.to) {
			low = mid + 1
		} else {
			high = mid
		}
	}

	const before = sorted[low - 1]
	const after = sorted[low]
	const overlaps =
		(!!before && before.to > record.from) ||
		(!!after && after.from === record.from && after.to === record.to)

	return { overlaps, at: low }
}

/** Skips presence over time already recorded, so two browsers' histories don't double up. */
export const importPage = async (
	importId: string,
	store: "presence" | "events",
	records: unknown[],
): Promise<{ added: number; skipped: number; invalid: number }> => {
	let invalid = 0
	const fresh: Array<PresenceRecord | ActivityEvent> = []

	for (const raw of records) {
		const record = store === "presence" ? cleanPresence(raw) : cleanEvent(raw)

		if (!record) {
			invalid++
			continue
		}

		const seen = await seenFor(importId, store, record.userId)

		if (store === "presence") {
			const sorted = seen as PresenceRecord[]
			const presence = record as PresenceRecord

			const place = placeIn(sorted, presence)

			if (place.overlaps) {
				continue
			}

			sorted.splice(place.at, 0, presence)
		} else {
			const keys = seen as Set<string>
			const key = eventKey(record as ActivityEvent)

			if (keys.has(key)) {
				continue
			}

			keys.add(key)
		}

		fresh.push(record)
	}

	if (fresh.length) {
		const db = await openDb()
		const tx = db.transaction(store, "readwrite")

		for (const record of fresh) {
			tx.objectStore(store).add(record)
		}

		await committed(tx)
		generation++
		announceChange(
			fresh.map((record) => record.userId),
			"all",
		)
	}

	return { added: fresh.length, skipped: records.length - fresh.length - invalid, invalid }
}

let lastLevel = -1

export const checkLevel = async (fresh = false): Promise<void> => {
	const bytes = (await measure(fresh).catch(() => null))?.activity

	if (bytes === undefined) {
		return
	}

	const level = levelOf(bytes, limits.activity)

	if (level !== lastLevel) {
		lastLevel = level
		void storage.set("activityLevel", { level, bytes, limitBytes: limits.activity })
	}
}

if (__BACKGROUND__) {
	SETTINGS.load(() => {
		const update = () => {
			setLimits(
				Number(SETTINGS.get("profile.activityLimit")) || 0,
				Number(SETTINGS.get("profile.trackedLimit")) || 0,
			)
			void checkLevel(true)
		}

		update()
		SETTINGS.onChange("profile.activityLimit", update)
		SETTINGS.onChange("profile.trackedLimit", update)
	})

	// A database that fails answers null, rather than leaving the page waiting.
	const answer = <T>(promise: Promise<T>, respond: Responder<T | null>) =>
		promise.then(
			(result) => respond(result),
			(err) => {
				console.error(err)
				respond(null)
			},
		)

	contentScript.listenAll({
		activityUsage(_, respond) {
			answer(getUsage(), respond)
		},
		activityClear(before, respond) {
			answer(
				clearActivity(before ?? undefined).then(() => checkLevel(true)),
				respond,
			)
		},
		activityClearUser(userId, respond) {
			answer(
				clearUser(userId).then(() => checkLevel(true)),
				respond,
			)
		},
		activityEvents({ userId, kinds, since }, respond) {
			answer(getEvents(userId, kinds, since), respond)
		},
		activityRecent({ before, beforeId, limit }, respond) {
			answer(
				getRecentEvents(before ?? Infinity, beforeId ?? Infinity, Math.min(limit ?? 30, 100)),
				respond,
			)
		},
		activityFillNames(found, respond) {
			answer(fillNames(Array.isArray(found) ? found : []), respond)
		},
		activityExportPage({ store, after, limit }, respond) {
			answer(exportPage(store, after, limit), respond)
		},
		activityImportPage({ importId, store, records }, respond) {
			answer(
				importPage(importId, store, Array.isArray(records) ? records : []).then(async (result) => {
					await checkLevel(true)
					return result
				}),
				respond,
			)
		},
	})
}
