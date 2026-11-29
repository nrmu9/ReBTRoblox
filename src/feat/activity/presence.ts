import { isId, isRecord } from "@/core/pageInput"
import { IS_BACKGROUND_PAGE, STORAGE } from "@/core/env"
import { backgroundScript, contentScript } from "@/core/messaging"
import {
	announceChange,
	checkLevel,
	committed,
	done,
	isFull,
	openDb,
	type PresenceRecord,
	userRange,
} from "@/feat/activity/store"

// Roblox no longer reports last online; only the background writes, so tabs can't race.

export type PresenceSegment = Omit<PresenceRecord, "id" | "userId">

export interface Observation {
	userId: number
	type: number
	location?: string
	placeId?: number
	subplaceId?: number
	gameId?: string
	seen: number
	start?: number
}

// Unseen this long, a state may have ended and restarted; pages poll every quarter hour or so.
const GAP = 30 * 60e3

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

// Pages hand what they see to the background, which writes it in order.
let record = (observations: Observation[]) => backgroundScript.send("recordPresences", observations)

if (IS_BACKGROUND_PAGE) {
	let queue = Promise.resolve()

	const apply = async (observations: Observation[]) => {
		if (await isFull()) {
			return
		}

		const db = await openDb()
		const tx = db.transaction("presence", "readwrite")
		const presence = tx.objectStore("presence")
		const changed = new Set<number>()
		const lastByUser = new Map<number, PresenceRecord | null>()

		for (const observation of observations.toSorted((a, b) => a.seen - b.seen)) {
			let last = lastByUser.get(observation.userId)

			if (last === undefined) {
				const cursor = await done(
					presence.index("user").openCursor(userRange(observation.userId), "prev"),
				)
				last = cursor?.value ?? null
			}

			if (!last) {
				// Offline says nothing about someone never seen online.
				if (observation.type === 0) {
					continue
				}
			} else if (
				sameState(last, observation) &&
				(observation.start ||
					observation.seen - last.to < GAP ||
					(liveSince !== null && liveSince <= last.to))
			) {
				last.to = Math.max(last.to, observation.seen)

				// A live start can arrive after a poll already noticed the state.
				if (observation.start && observation.start < last.from) {
					last.from = observation.start
					last.exact = true
				}

				presence.put(last)
				changed.add(observation.userId)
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
			}

			next.id = (await done(presence.add(next))) as number
			lastByUser.set(observation.userId, next)
			changed.add(observation.userId)
		}

		await committed(tx)

		if (changed.size) {
			announceChange(changed)
		}

		void checkLevel()
	}

	record = (observations) => {
		for (const observation of observations) {
			if (observation.seen >= (latest.get(observation.userId)?.seen ?? 0)) {
				latest.set(observation.userId, { type: observation.type, seen: observation.seen })
			}
		}

		queue = queue.then(() => apply(observations)).catch((err) => console.error(err))
	}

	// Moves history kept in extension storage, one key per user, into the database once.
	queue = queue
		.then(async () => {
			const all: Record<string, any> = await new Promise((resolve) => STORAGE.get(null, resolve))
			const keys = Object.keys(all).filter((key) => key.startsWith("presence:"))

			if (!keys.length) {
				return
			}

			const db = await openDb()
			const tx = db.transaction("presence", "readwrite")

			for (const key of keys) {
				for (const segment of all[key] as PresenceSegment[]) {
					tx.objectStore("presence").add({ ...segment, userId: Number(key.slice(9)) })
				}
			}

			await committed(tx)
			await new Promise<void>((resolve) => STORAGE.remove([...keys, "presencePrunedAt"], resolve))
		})
		.catch((err) => console.error("[btr] could not move presence history", err))

	contentScript.listen("recordPresences", (observations: Observation[]) => record(observations))

	contentScript.listen("getPresenceHistory", async (userId, respond) => {
		const db = await openDb()
		const records = await done(
			db.transaction("presence").objectStore("presence").index("user").getAll(userRange(userId)),
		)

		respond(records.map(({ id: _id, userId: _userId, ...segment }) => segment))
	})

	// The next record's start if seen live, now if still live, otherwise when last seen.
	const endGiven = (record: PresenceRecord, next: PresenceRecord | undefined) => {
		if (next) {
			return next.exact ? next.from : record.to
		}

		return liveSince !== null && record.to >= liveSince ? Date.now() : record.to
	}

	const endOf = async (presence: IDBObjectStore, record: PresenceRecord) => {
		const next = await done(
			presence
				.index("user")
				.openCursor(IDBKeyRange.bound([record.userId, record.from], [record.userId, Infinity], true)),
		)

		return endGiven(record, next?.value)
	}

	contentScript.listen("getPlayedTogether", async (userId, respond) => {
		const db = await openDb()
		const presence = db.transaction("presence").objectStore("presence")
		const records = await done(presence.index("user").getAll(userRange(userId)))
		const together: Record<number, Array<{ userId: number; from: number; to: number }>> = {}
		// Everyone else in a server, asked for once however many sessions were in it.
		const servers = new Map<string, Array<{ other: PresenceRecord; end: number }>>()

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
				const inServer = (await done(presence.index("game").getAll(session.gameId))).filter(
					(other: PresenceRecord) => other.userId !== userId,
				)
				const ends = await Promise.all(
					inServer.map((other: PresenceRecord) => endOf(presence, other)),
				)
				others = inServer.map((other: PresenceRecord, i: number) => ({ other, end: ends[i] }))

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
}

/** `starts` holds the exact start times Roblox's realtime connection gives, by user id. */
export const recordPresences = (presences: unknown[], starts?: Record<string, unknown>): void => {
	const seen = Date.now()
	const observations: Observation[] = []

	for (const presence of presences) {
		if (!isRecord(presence)) {
			continue
		}

		const { userId, userPresenceType: type, lastLocation, gameId } = presence
		const placeId = presence.rootPlaceId || presence.placeId

		// Invisible and anything newer are not states to show.
		if (!Number.isSafeInteger(userId) || typeof type !== "number" || !(type >= 0 && type <= 3)) {
			continue
		}

		const start = starts?.[userId as number]

		observations.push({
			userId: userId as number,
			type,
			seen,
			// Website and Studio are all Roblox says when it has nothing more.
			...(type >= 2 && typeof lastLocation === "string" && !/^(Website|Studio)?$/.test(lastLocation)
				? { location: lastLocation.slice(0, 200) }
				: {}),
			...(type === 2 && isId(placeId) ? { placeId } : {}),
			...(type === 2 && isId(presence.placeId) && presence.placeId !== placeId
				? { subplaceId: presence.placeId }
				: {}),
			...(type === 2 && typeof gameId === "string" && gameId && gameId.length <= 64 ? { gameId } : {}),
			// A start in the future or long gone is not one to trust.
			...(typeof start === "number" && start > 0 && start <= seen && seen - start < 24 * 60 * 60e3
				? { start }
				: {}),
		})
	}

	if (observations.length) {
		record(observations)
	}
}

export const getPresenceHistory = async (userId: number): Promise<PresenceSegment[]> =>
	(await backgroundScript.ask("getPresenceHistory", userId)) ?? []

export type PlayedTogether = Record<number, Array<{ userId: number; from: number; to: number }>>

/** Who shared a server with the user, by the start of each of their sessions. */
export const getPlayedTogether = async (userId: number): Promise<PlayedTogether> =>
	(await backgroundScript.ask("getPlayedTogether", userId)) ?? {}

export const onActivityChange = (userIds: number[], callback: () => void): (() => void) => {
	const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
		const change = changes.activityChanged?.newValue as { users: number[] | null } | undefined

		if (
			areaName === "local" &&
			change &&
			(!change.users || change.users.some((id) => userIds.includes(id)))
		) {
			callback()
		}
	}

	chrome.storage.onChanged.addListener(listener)
	return () => chrome.storage.onChanged.removeListener(listener)
}

export const onPresenceHistoryChange = (
	userId: number,
	callback: (segments: PresenceSegment[]) => void,
): (() => void) => onActivityChange([userId], () => void getPresenceHistory(userId).then(callback))
