import { storage } from "@/platform/extensionStorage"
import { isId, isRecord } from "@/platform/pageInput"
import { contentScript } from "@/platform/messaging"
import {
	announceChange,
	checkLevel,
	generation,
	isFull,
	openDb,
	readPresence,
	type ActivityStore,
	type PresenceRecord,
	userRange,
} from "@/features/activity/store"
import { getState, setState, type StateKey } from "@/features/activity/state"
import { recordWith, type Observation, type PresenceSegment } from "@/features/activity/presence"
import { arrayOf } from "@/api/check"
import { request, type Source } from "@/platform/idb"
import { must } from "@/util"
import type { UserId } from "@/api/ids"

// The background's side of presence history. Only it writes, so tabs can't race.

const PRESENCE_MOVED = "presenceMoved" satisfies StateKey

// Unseen this long, a state may have ended and restarted. Pages poll every quarter hour or so.
const GAP = 30 * 60e3
/** Above Roblox's cap of 1,000 friends. A page asking for more gets the first ones. */
const MAX_LAST_ONLINE = 2000

/** Since when the live connection has missed nothing, or null while it is down. */
let liveSince: number | null = null

export const setLiveSince = (since: number | null): void => {
	liveSince = since
}

export const isLive = (): boolean => liveSince !== null

const latest = new Map<number, { type: number; seen: number }>()

/** 0 offline, 1 online, 2 in a game, 3 in Studio. */
export const latestPresence = (userId: number): number | null => latest.get(userId)?.type ?? null

const sameState = (segment: PresenceSegment, observation: Observation) =>
	segment.type === observation.type &&
	segment.location === observation.location &&
	segment.placeId === observation.placeId &&
	segment.subplaceId === observation.subplaceId &&
	segment.gameId === observation.gameId

// Servers everyone has left. Their players and end times no longer change.
const closedServers = new Map<string, Array<{ other: PresenceRecord; end: number }>>()
const MAX_CLOSED_SERVERS = 5000
let cachedGeneration = generation

let queue = Promise.resolve()

const apply = async (observations: Observation[]) => {
	if (await isFull()) {
		return
	}

	const db = await openDb()
	const tx = db.transaction("presence", "readwrite")
	const presence = tx.store("presence")
	const changed = new Set<number>()
	// Those whose only change was being seen in the same state for longer.
	const extended = new Set<number>()
	const lastByUser = new Map<number, PresenceRecord | null>()

	for (const observation of observations.toSorted((a, b) => a.seen - b.seen)) {
		let last = lastByUser.get(observation.userId)

		if (last === undefined) {
			last = (await presence.index("user").first(userRange(observation.userId), "prev")) ?? null
		}

		if (!last) {
			// Offline says nothing about someone never seen online, unless the watcher asked.
			if (observation.type === 0 && !observation.checked) {
				continue
			}
		} else if (
			sameState(last, observation) &&
			(observation.start ||
				observation.seen - last.to < GAP ||
				(liveSince !== null && liveSince <= last.to))
		) {
			last.to = Math.max(last.to, observation.seen)

			if (observation.checked) {
				last.checks = (last.checks ?? 0) + 1
			}

			// A live start can arrive after a poll already noticed the state.
			if (observation.start && observation.start < last.from) {
				last.from = observation.start
				last.exact = true
				changed.add(observation.userId)
			} else {
				extended.add(observation.userId)
			}

			presence.put(last)
			continue
		} else if (observation.seen < last.to) {
			// Older than what is already known, from a slow response.
			continue
		}

		const next: PresenceRecord = {
			userId: observation.userId,
			type: observation.type,
			from: Math.max(observation.start ?? observation.seen, last?.from ?? 0),
			to: observation.seen,
			...(observation.start ? { exact: true } : {}),
			...(observation.location ? { location: observation.location } : {}),
			...(observation.placeId ? { placeId: observation.placeId } : {}),
			...(observation.subplaceId ? { subplaceId: observation.subplaceId } : {}),
			...(observation.gameId ? { gameId: observation.gameId } : {}),
			...(observation.checked ? { checks: 1 } : {}),
		}

		next.id = Number(await request(presence.add(next)))
		lastByUser.set(observation.userId, next)
		changed.add(observation.userId)

		// Someone back in a server that had emptied.
		if (next.gameId) {
			closedServers.delete(next.gameId)
		}
	}

	await tx.committed()

	if (changed.size) {
		announceChange(changed, "presence")
	}

	if (extended.size) {
		announceChange(extended, "extend")
	}

	void checkLevel()
}

const write = (observations: Observation[]) => {
	for (const observation of observations) {
		if (observation.seen >= (latest.get(observation.userId)?.seen ?? 0)) {
			latest.set(observation.userId, { type: observation.type, seen: observation.seen })
		}
	}

	queue = queue.then(() => apply(observations)).catch((err) => console.error(err))
}

recordWith(write)

// Moves history kept in extension storage, one key per user, into the database once.
queue = queue
	.then(async () => {
		// Reading all of storage also pulls in the spending backup, so the move runs once.
		if (await getState(PRESENCE_MOVED)) {
			return
		}

		const all: Record<string, unknown> = await storage.getAll()
		const keys = Object.keys(all).filter((key): key is `presence:${number}` =>
			key.startsWith("presence:"),
		)

		if (keys.length) {
			const db = await openDb()
			const tx = db.transaction("presence", "readwrite")

			for (const key of keys) {
				const userId = Number(key.slice(9))
				const segments = arrayOf(all[key], (segment) =>
					isRecord(segment) ? readPresence({ ...segment, userId }) : null,
				)

				for (const segment of segments ?? []) {
					tx.store("presence").add(segment)
				}
			}

			await tx.committed()
			await storage.remove([...keys, "presencePrunedAt"])
		}

		await setState(PRESENCE_MOVED, true)
	})
	.catch((err) => console.error("[btr] could not move presence history", err))

contentScript.listen("recordPresences", (observations: Observation[]) => write(observations))

contentScript.listen("getPresenceHistory", async (userId, respond) => {
	const db = await openDb()
	const records = await db.transaction("presence").store("presence").index("user").getAll(userRange(userId))

	respond(records.map(({ id: _id, userId: _userId, ...segment }) => segment))
})

// Walks back from the newest record, as lastSeenAt does over the whole history.
const lastOnline = async (index: Source<PresenceRecord>, userId: number): Promise<number | null> => {
	let later: PresenceRecord | undefined
	let online: number | null = null

	await index.each(userRange(userId), "prev", (record) => {
		if (record && record.type > 0) {
			online = later?.exact ? later.from : record.to
		} else if (record) {
			later = record
		}

		return !!record && online === null
	})

	return online
}

contentScript.listen("getLastOnline", async (userIds, respond) => {
	const ids = Array.isArray(userIds) ? userIds.filter(isId).slice(0, MAX_LAST_ONLINE) : []
	const db = await openDb()
	const index = db.transaction("presence").store("presence").index("user")
	const times = await Promise.all(ids.map((userId) => lastOnline(index, userId)))
	const found: Record<number, number> = {}

	ids.forEach((userId, i) => {
		const time = times[i]

		if (time) {
			found[userId] = time
		}
	})

	respond(found)
})

// The next record's start if seen live, now if still live, otherwise when last seen.
const endGiven = (record: PresenceRecord, next: PresenceRecord | undefined) => {
	if (next) {
		return next.exact ? next.from : record.to
	}

	return liveSince !== null && record.to >= liveSince ? Date.now() : record.to
}

/** `closed` once a later record fixes the end. */
const endOf = async (presence: ActivityStore<"presence">, record: PresenceRecord) => {
	const next = await presence
		.index("user")
		.first(IDBKeyRange.bound([record.userId, record.from], [record.userId, Infinity], true))

	return { end: endGiven(record, next), closed: !!next }
}

type InServer = Array<{ other: PresenceRecord; end: number }>

/** Everyone in a server, with when each left. */
const playersIn = async (presence: ActivityStore<"presence">, gameId: string): Promise<InServer> => {
	if (cachedGeneration !== generation) {
		closedServers.clear()
		cachedGeneration = generation
	}

	const cached = closedServers.get(gameId)

	if (cached) {
		return cached
	}

	const inServer = await presence.index("game").getAll(gameId)
	const ends = await Promise.all(inServer.map((other) => endOf(presence, other)))
	const players = inServer.map((other, i) => ({ other, end: must(ends[i], "end").end }))

	if (ends.every((end) => end.closed)) {
		closedServers.set(gameId, players)

		if (closedServers.size > MAX_CLOSED_SERVERS) {
			closedServers.delete(must(closedServers.keys().next().value, "oldest server"))
		}
	}

	return players
}

contentScript.listen("getPlayedTogether", async (userId, respond) => {
	const db = await openDb()
	const presence = db.transaction("presence").store("presence")
	const records = await presence.index("user").getAll(userRange(userId))
	const together: Record<number, Array<{ userId: UserId; from: number; to: number }>> = {}
	// Everyone else in a server, asked for once however many sessions were in it.
	const servers = new Map<string, InServer>()

	for (const [index, session] of records.entries()) {
		if (!session.gameId) {
			continue
		}

		// In order of start already, so the next one is at hand.
		let next = index + 1

		while (records[next]?.from === session.from) {
			next++
		}

		const end = endGiven(session, records[next])
		let others = servers.get(session.gameId)

		if (!others) {
			others = (await playersIn(presence, session.gameId)).filter(
				({ other }) => other.userId !== userId,
			)
			servers.set(session.gameId, others)
		}

		for (const { other, end: otherEnd } of others) {
			if (other.from < end && otherEnd > session.from) {
				;(together[session.from] ??= []).push({
					userId: other.userId,
					from: other.from,
					to: otherEnd,
				})
			}
		}
	}

	respond(together)
})
