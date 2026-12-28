import { isRecord } from "@/api/check"
import { announceChange, isFull, isSamplesFull, openDb } from "@/features/activity/store"
import { HOUR } from "@/util/time"
import type { ActivityEvent, ProfileChange } from "@/features/activity/events"
import type { ActivityState, StateKey } from "@/features/activity/state"

export interface AlongWith {
	states?: Partial<ActivityState>
	forget?: readonly StateKey[]
	/** Events that turned out wrong. */
	drop?: readonly number[]
	/** Count changes whose people are among these events. */
	named?: readonly number[]
}

/**
 * Logs what a check found together with the snapshot it leaves. A worker stopped halfway saves neither,
 * so the next check finds the same changes again. Look everything up before this, not after.
 * Past the size limit only the snapshot is saved.
 */
export const writeLog = async (all: readonly ActivityEvent[], also: AlongWith = {}): Promise<void> => {
	const { states = {}, forget = [], drop = [], named = [] } = also
	const samples = all.some((event) => event.kind === "sample")
	const others = named.length > 0 || all.some((event) => event.kind !== "sample")
	const [samplesFull, full] = await Promise.all([samples && isSamplesFull(), others && isFull()])
	const events = all.filter((event) => (event.kind === "sample" ? !samplesFull : !full))

	if (!events.length && !drop.length && !forget.length && !Object.keys(states).length) {
		return
	}

	const db = await openDb()
	const tx = db.transaction(["events", "state"], "readwrite")
	const log = tx.store("events")
	const state = tx.store("state")

	events.forEach((event) => log.add(event))
	drop.forEach((id) => log.delete(id))
	forget.forEach((key) => state.delete(key))

	for (const [key, value] of Object.entries(states)) {
		state.put(value, key)
	}

	const markNamed = async (id: number) => {
		const stored = await log.getStored(id)

		if (isRecord(stored)) {
			log.putStored({ ...stored, named: true })
		}
	}

	await Promise.all([...(full ? [] : named.map(markNamed)), tx.committed()])

	if (events.length || drop.length) {
		announceChange(new Set(all.map((event) => event.userId)))
	}
}

const LONG_GAP = 3 * HOUR

/** How early a change could have been, kept only when nobody looked for far longer than `every`. */
export const sinceLook = (looked: number | undefined, now: number, every = 0): { from?: number } =>
	looked !== undefined && now - looked >= Math.max(LONG_GAP, 2 * every) ? { from: looked } : {}

export const changeEvents = (
	userId: number,
	at: number,
	changes: readonly ProfileChange[],
	since: { from?: number } = {},
): ActivityEvent[] =>
	changes.map((change): ActivityEvent => ({ userId, at, kind: "profileChanged", ...change, ...since }))
