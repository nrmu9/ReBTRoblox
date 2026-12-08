import { isRecord } from "@/api/check"
import { isOneOf } from "@/platform/pageInput"
import { storage } from "@/platform/extensionStorage"
import type { Responder } from "@/platform/messages"
import { contentScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { must } from "@/util"
import { defineDb, openDb as open, optionals, type Database, type Source, type StoreOf } from "@/platform/idb"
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

type EventKind = ActivityEvent["kind"]

const EVENT_KINDS = [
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
] as const satisfies readonly EventKind[]

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

const isInteger = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value)

const isString = (value: unknown): value is string => typeof value === "string"

const isTrue = (value: unknown): value is true => value === true

const isAvatarItem = (value: unknown): value is AvatarItem =>
	isRecord(value) && isInteger(value["id"]) && isString(value["name"])

const isItems = (value: unknown): value is NonNullable<ActivityEvent["items"]> =>
	isRecord(value) &&
	Array.isArray(value["added"]) &&
	Array.isArray(value["removed"]) &&
	value["added"].every(isAvatarItem) &&
	value["removed"].every(isAvatarItem)

/** A record as the database keeps it. Any type is kept: only the import limits them. */
export const readPresence = (json: unknown): PresenceRecord | null => {
	if (!isRecord(json)) {
		return null
	}

	const { userId, type, from, to } = json
	const rest = optionals<Omit<PresenceRecord, "userId" | "type" | "from" | "to">>(json, {
		id: isInteger,
		exact: isTrue,
		location: isString,
		placeId: isInteger,
		subplaceId: isInteger,
		gameId: isString,
		checks: isInteger,
	})

	return rest && isInteger(userId) && isInteger(type) && isTime(from) && isTime(to)
		? { ...rest, userId, type, from, to }
		: null
}

/** An event as the database keeps it. `before` and `after` are whatever its field holds. */
export const readEvent = (json: unknown): ActivityEvent | null => {
	if (!isRecord(json)) {
		return null
	}

	const { userId, at, kind } = json
	const rest = optionals<Omit<ActivityEvent, "userId" | "at" | "kind" | "before" | "after">>(json, {
		id: isInteger,
		exact: (exact): exact is boolean => typeof exact === "boolean",
		otherId: isInteger,
		name: isString,
		displayName: isString,
		gone: isTrue,
		field: isString,
		items: isItems,
	})

	return rest && isInteger(userId) && isTime(at) && isOneOf(kind, EVENT_KINDS)
		? {
				...rest,
				userId,
				at,
				kind,
				...("before" in json ? { before: json["before"] } : {}),
				...("after" in json ? { after: json["after"] } : {}),
			}
		: null
}

export const ACTIVITY_DB = defineDb({
	name: "rebtroblox-activity",
	version: 5,
	stores: {
		presence: {
			read: readPresence,
			keyPath: "id",
			autoIncrement: true,
			// game: who else was in a server, for playing together.
			indexes: { user: ["userId", "from"], to: "to", game: "gameId" },
		},
		events: {
			read: readEvent,
			keyPath: "id",
			autoIncrement: true,
			// other: who an event is about, so a name seen once outlives the account.
			// kind: the newest events are found without stepping over samples, which far outnumber them.
			indexes: {
				user: ["userId", "at"],
				at: "at",
				other: "otherId",
				kind: ["kind", "at"],
				userKind: ["userId", "kind", "at"],
			},
		},
		// Snapshots compared against to find changes. Each key is read in src/features/activity/state.ts.
		state: { read: (value: unknown): unknown => value },
	},
})

export type ActivityStores = typeof ACTIVITY_DB.stores
export type ActivityStore<M extends keyof ActivityStores> = StoreOf<ActivityStores, M>

export const openDb = (): Promise<Database<ActivityStores>> => open(ACTIVITY_DB)

export const userRange = (userId: number) => IDBKeyRange.bound([userId, -Infinity], [userId, Infinity])

const MB = 1024 * 1024

export interface ActivityUsage {
	/** Presence and every event except tracked counts. */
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

const newest = async <V>(source: Source<V>, range: IDBKeyRange | null, keep = (_: V) => true) => {
	const found: V[] = []
	let read = 0

	await source.each(range, "prev", (value) => {
		if (found.length >= MEASURED || read++ >= MEASURED * 20) {
			return false
		}

		if (value !== null && keep(value)) {
			found.push(value)
		}

		return true
	})

	return found
}

const measure = async (fresh = false) => {
	if (!fresh && cachedSizes && Date.now() - cachedSizes.at < 60e3) {
		return cachedSizes.sizes
	}

	const db = await openDb()
	const tx = db.transaction(["presence", "events"])
	const presence = tx.store("presence")
	const events = tx.store("events")
	const [presenceCount, eventCount, sampleCount, presenceSeen, eventSeen, sampleSeen] = await Promise.all([
		presence.count(),
		events.count(),
		events.index("kind").count(samplesRange()),
		newest(presence, null),
		newest(events, null, (event) => event.kind !== "sample"),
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
	const first = await db.transaction("presence").store("presence").index("to").first()
	const sizes = await measure(true)

	return {
		bytes: sizes.activity,
		limitBytes: limits.activity,
		presence: sizes.presence,
		events: sizes.events,
		oldest: first?.to ?? null,
		sampleBytes: sizes.samples,
		sampleLimitBytes: limits.samples,
		samples: sizes.sampleCount,
	}
}

/** "extend" only moved the end of current presence later. A page can show that without rereading. */
export type ChangeKind = "extend" | "presence" | "events" | "all"

export interface ActivityChange {
	/** Users who changed, or null for everyone. */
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

/** The bigger change wins. */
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

/** Null if nothing changed for this person. */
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
		tx.store("presence").clear()
		tx.store("events").clear()
		// The friend lists and profiles stay, so changes keep being noticed.
		await tx.committed()
	} else {
		const range = IDBKeyRange.upperBound(before, true)

		await Promise.all([
			tx.store("presence").index("to").deleteAll(range),
			tx.store("events").index("at").deleteAll(range),
			tx.committed(),
		])
	}

	cachedSizes = null
	generation++
	announceChange(null)
}

/** Bumped when older records change, so caches of them start over. */
export let generation = 0

export const clearUser = async (userId: number): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction(["presence", "events"], "readwrite")

	await Promise.all([
		tx.store("presence").index("user").deleteAll(userRange(userId)),
		tx.store("events").index("user").deleteAll(userRange(userId)),
		tx.committed(),
	])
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
	const store = db.transaction("events").store("events")

	if (!kinds) {
		const events = await store
			.index("user")
			.getAll(IDBKeyRange.bound([userId, since], [userId, Infinity]))
		return events.toReversed()
	}

	const index = store.index("userKind")
	const lists = await Promise.all(
		[...new Set(kinds)].map((kind) =>
			index.getAll(IDBKeyRange.bound([userId, kind, since], [userId, kind, Infinity])),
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

/** Fills in names found since for events logged without them, and marks accounts found gone. Events that have names keep theirs. */
export const fillNames = async (found: readonly EventNames[]): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")
	const events = tx.store("events")

	const fill = async ({ id, name, displayName, gone }: EventNames) => {
		const named = typeof name === "string" && typeof displayName === "string"

		if (!Number.isSafeInteger(id) || (!named && gone !== true)) {
			return
		}

		const event = await events.get(id)

		if (event?.otherId && ((named && !event.name) || (gone === true && !event.gone))) {
			events.put({
				...event,
				...(named && !event.name ? { name, displayName } : {}),
				...(gone === true ? { gone } : {}),
			})
		}
	}

	await Promise.all([...found.map(fill), tx.committed()])
}

/** The newest events except samples, before the one at `before` with id `beforeId`. */
export const getRecentEvents = async (before = Infinity, beforeId = Infinity, limit = 30) => {
	const db = await openDb()
	const index = db.transaction("events").store("events").index("kind")

	const newestOf = async (kind: string) => {
		const found: ActivityEvent[] = []

		await index.each(IDBKeyRange.bound([kind, -Infinity], [kind, before]), "prev", (event) => {
			if (found.length >= limit) {
				return false
			}

			if (event && !(event.at === before && event.id !== undefined && event.id >= beforeId)) {
				found.push(event)
			}

			return true
		})

		return found
	}

	const kinds = EVENT_KINDS.filter((kind) => kind !== "sample")
	const found = (await Promise.all(kinds.map(newestOf))).flat()
	return found.toSorted((a, b) => b.at - a.at || (b.id ?? 0) - (a.id ?? 0)).slice(0, limit)
}

/**
 * Paged, as one message holding all of it can pass the browser's message size limit.
 * `next` is the id the following page starts after, or null for the last page.
 */
export const exportPage = async (store: "presence" | "events", after: number, limit: number) => {
	const db = await openDb()
	const source = db.transaction(store).store(store)
	const range = IDBKeyRange.lowerBound(after, true)
	const [ids, records] = await Promise.all([source.getAllKeys(range, limit), source.getAll(range, limit)])
	const last = ids.at(-1)

	return { records, next: ids.length === limit && typeof last === "number" ? last : null }
}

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

/** Checked as the log reads it, so nothing goes in that the log can't show. The id is the database's own. */
const cleanEvent = (json: unknown): ActivityEvent | null => {
	if (!isRecord(json)) {
		return null
	}

	const { id: _id, ...event } = json
	return readEvent(event)
}

const eventKey = (event: ActivityEvent) =>
	JSON.stringify([event.at, event.kind, event.field ?? null, event.otherId ?? null])

/** Read once per person per import, so a file in many pages reads no one twice. */
const seenPerImport = <T>(load: (userId: number) => Promise<T>) => {
	let current: string | null = null
	const byUser = new Map<number, T>()

	return async (importId: string, userId: number): Promise<T> => {
		if (importId !== current) {
			current = importId
			byUser.clear()
		}

		let seen = byUser.get(userId)

		if (!seen) {
			seen = await load(userId)
			byUser.set(userId, seen)
		}

		return seen
	}
}

const presenceSeen = seenPerImport(async (userId) => {
	const db = await openDb()
	const records = await db.transaction("presence").store("presence").index("user").getAll(userRange(userId))
	return records.toSorted((a, b) => a.from - b.from)
})

const eventsSeen = seenPerImport(async (userId) => {
	const db = await openDb()
	const events = await db.transaction("events").store("events").index("user").getAll(userRange(userId))
	return new Set(events.map(eventKey))
})

/** Records in `sorted` never overlap. `at` is where `record` goes. */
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

const freshPresence = async (importId: string, records: unknown[]) => {
	const fresh: PresenceRecord[] = []
	let invalid = 0

	for (const raw of records) {
		const record = cleanPresence(raw)

		if (!record) {
			invalid++
			continue
		}

		const sorted = await presenceSeen(importId, record.userId)
		const place = placeIn(sorted, record)

		if (!place.overlaps) {
			sorted.splice(place.at, 0, record)
			fresh.push(record)
		}
	}

	return { fresh, invalid }
}

const freshEvents = async (importId: string, records: unknown[]) => {
	const fresh: ActivityEvent[] = []
	let invalid = 0

	for (const raw of records) {
		const record = cleanEvent(raw)

		if (!record) {
			invalid++
			continue
		}

		const keys = await eventsSeen(importId, record.userId)
		const key = eventKey(record)

		if (!keys.has(key)) {
			keys.add(key)
			fresh.push(record)
		}
	}

	return { fresh, invalid }
}

/** Skips presence over time already recorded, so two browsers' histories don't double up. */
export const importPage = async (
	importId: string,
	store: "presence" | "events",
	records: unknown[],
): Promise<{ added: number; skipped: number; invalid: number }> => {
	const found =
		store === "presence"
			? { store, ...(await freshPresence(importId, records)) }
			: { store, ...(await freshEvents(importId, records)) }
	const { fresh, invalid } = found

	if (fresh.length) {
		const db = await openDb()
		const tx = db.transaction(store, "readwrite")

		if (found.store === "presence") {
			found.fresh.forEach((record) => tx.store("presence").add(record))
		} else {
			found.fresh.forEach((record) => tx.store("events").add(record))
		}

		await tx.committed()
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
