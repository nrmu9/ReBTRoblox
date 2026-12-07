import type { SpendKind, SpendRecord } from "@/features/spending/data"
import type { EarnKind, Hold, PendingEntry } from "@/features/spending/earnData"
import type { MoveKind } from "@/features/spending/moveData"
import { storage } from "@/platform/extensionStorage"
import {
	backupAtKey,
	backupChunkKey,
	backupKey,
	decodeBackup,
	encodeChunk,
	planBackup,
} from "@/features/spending/backup"
import { isRecord } from "@/platform/pageInput"
import { must } from "@/util"

export type ScanKind = SpendKind | EarnKind | MoveKind

// IndexedDB, as a heavy spender's thousands of purchases outgrow extension storage.

export interface ScanState {
	/** Where an unfinished run picks up, or null if none is under way. */
	cursor: string | null
	/** The unfinished run is catching up on new transactions, and stops at what was read before. */
	catchingUp: boolean
	/** The whole history has been read once. */
	complete: boolean
	/** Roblox stopped paging before the end of the history. */
	reachedLimit: boolean
	/** When a run last finished. */
	checkedAt: number
	/** Runs in a row that ended on Roblox failing at the same cursor. */
	failedRuns: number
	/** Bumped when a kind starts keeping records it used to skip, so its history is read again once. */
	version?: number
	/** Every transaction up to this time has been read once, so a catch-up can stop there. */
	seenTo?: number | undefined
	/** The newest transaction the unfinished run has read, which becomes seenTo when it ends. */
	runNewest?: number | undefined
}

export const newScanState = (): ScanState => ({
	cursor: null,
	catchingUp: false,
	complete: false,
	reachedLimit: false,
	checkedAt: 0,
	failedRuns: 0,
})

/** The newest and oldest times on a page of Roblox's transactions, or null if none has one. */
export const pageTimes = (page: readonly unknown[]): { newest: number; oldest: number } | null => {
	const times = page.flatMap((raw) => {
		const created = isRecord(raw) ? raw["created"] : undefined
		const at = typeof created === "string" ? Date.parse(created) : Number.NaN
		return Number.isFinite(at) ? [at] : []
	})

	return times.length ? { newest: Math.max(...times), oldest: Math.min(...times) } : null
}

/**
 * A catch-up is done at a page with a record it already has, or one reaching back to what was read
 * before; the second covers kinds that keep few records, like trades that only ever gave Robux.
 */
export const caughtUp = (known: number, oldest: number | undefined, seenTo: number | undefined): boolean =>
	known > 0 || (oldest !== undefined && seenTo !== undefined && oldest <= seenTo)

const DB_NAME = "rebtroblox-spending"

let dbPromise: Promise<IDBDatabase> | null = null

const openDb = (): Promise<IDBDatabase> =>
	(dbPromise ??= new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 2)

		req.onupgradeneeded = (ev) => {
			const db = req.result

			if (ev.oldVersion < 1) {
				const records = db.createObjectStore("transactions", { keyPath: ["userId", "id"] })
				records.createIndex("time", ["userId", "at"])
				// Each kind's ScanState, by "userId:kind".
				db.createObjectStore("scans")
			}

			if (ev.oldVersion < 2) {
				must(req.transaction, "upgrade")
					.objectStore("transactions")
					.createIndex("kind", ["userId", "kind"])
			}
		}

		req.onsuccess = () => resolve(req.result)
		req.onerror = () => {
			dbPromise = null
			reject(req.error)
		}
	}))

const done = <T>(req: IDBRequest<T>): Promise<T> =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error)
	})

const committed = (tx: IDBTransaction): Promise<void> =>
	new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve()
		tx.onerror = () => reject(tx.error)
		tx.onabort = () => reject(tx.error)
	})

const scanKey = (userId: number, kind: ScanKind | "pending") => `${userId}:${kind}`
const userScans = (userId: number) => IDBKeyRange.bound(`${userId}:`, `${userId}:￿`)
const kindOfKey = (userId: number, key: IDBValidKey) => String(key).slice(String(userId).length + 1)

/** Puts the backup back when the database has nothing for this user, as after the browser cleared it. */
const restoreBackup = async (userId: number): Promise<void> => {
	const db = await openDb()
	const keys = await done(db.transaction("scans").objectStore("scans").getAllKeys(userScans(userId)))

	if (keys.some((key) => kindOfKey(userId, key) !== "pending")) {
		return
	}

	const key = backupKey(userId)
	const backup = (await storage.get(key))[key]
	const years = backup?.version === 2 ? Object.keys(backup.years) : []
	const stored = years.length ? await storage.get(years.map((year) => backupChunkKey(userId, year))) : {}
	const chunks = Object.fromEntries(years.map((year) => [year, stored[backupChunkKey(userId, year)]]))
	const records = await decodeBackup(backup, userId, chunks)

	if (!backup || !records) {
		return
	}

	const tx = db.transaction(["transactions", "scans"], "readwrite")

	for (const record of records) {
		tx.objectStore("transactions").put(record)
	}

	for (const [kind, state] of Object.entries(backup.scans)) {
		tx.objectStore("scans").put(state, scanKey(userId, kind as ScanKind))
	}

	await committed(tx)
	cached = null
}

const restoring = new Map<number, Promise<void>>()

// Once per user and background start; a failed restore leaves an ordinary first read.
const restored = (userId: number): Promise<void> => {
	let promise = restoring.get(userId)

	if (!promise) {
		promise = restoreBackup(userId).catch((error: unknown) =>
			console.warn("[btr] history restore failed", error),
		)
		restoring.set(userId, promise)
	}

	return promise
}

/** Saves the copy; the caller decides how often, as it rereads and packs the whole history. */
export const saveBackup = async (userId: number): Promise<void> => {
	if (devRecords()) {
		return
	}

	const scans = await getScanStates(userId)
	const records = await getRecords(userId)
	const now = Date.now()

	if (!records.length) {
		await storage.set(backupAtKey(userId), now)
		return
	}

	const key = backupKey(userId)
	const plan = planBackup(records, scans, (await storage.get(key))[key], now)

	// Storage changes are copied to every open tab, so only changed years are written.
	for (const [year, list] of plan.write) {
		await storage.set(backupChunkKey(userId, year), await encodeChunk(list))
	}

	await storage.set(key, plan.index)
	await storage.set(backupAtKey(userId), now)

	if (plan.remove.length) {
		await storage.remove(plan.remove.map((year) => backupChunkKey(userId, year)))
	}
}

export const backupSavedAt = async (userId: number): Promise<number> => {
	const key = backupAtKey(userId)
	return (await storage.get(key))[key] ?? 0
}

export const getScanState = async (userId: number, kind: ScanKind): Promise<ScanState> => {
	await restored(userId)
	const db = await openDb()
	const state = await done<ScanState | undefined>(
		db.transaction("scans").objectStore("scans").get(scanKey(userId, kind)),
	)
	return { ...newScanState(), ...state }
}

/** Every kind's state that was ever saved. */
export const getScanStates = async (userId: number): Promise<Partial<Record<ScanKind, ScanState>>> => {
	await restored(userId)
	const store = (await openDb()).transaction("scans").objectStore("scans")
	const [keys, states] = await Promise.all([
		done(store.getAllKeys(userScans(userId))),
		done<ScanState[]>(store.getAll(userScans(userId))),
	])
	const scans: Partial<Record<ScanKind, ScanState>> = {}

	keys.forEach((key, i) => {
		const kind = kindOfKey(userId, key)

		if (kind !== "pending" && states[i]) {
			scans[kind as ScanKind] = { ...newScanState(), ...states[i] }
		}
	})

	return scans
}

export const stateOf = (scans: Partial<Record<ScanKind, ScanState>>, kind: ScanKind): ScanState =>
	scans[kind] ?? newScanState()

export const countKind = async (userId: number, kind: SpendRecord["kind"]): Promise<number> => {
	const fake = devRecords()

	if (fake) {
		return fake.filter((record) => record.kind === kind).length
	}

	await restored(userId)
	const index = (await openDb()).transaction("transactions").objectStore("transactions").index("kind")
	return done(index.count([userId, kind]))
}

export const setScanState = async (userId: number, kind: ScanKind, state: ScanState): Promise<void> => {
	await restored(userId)
	const db = await openDb()
	const tx = db.transaction("scans", "readwrite")
	tx.objectStore("scans").put(state, scanKey(userId, kind))
	await committed(tx)
}

export interface PendingState {
	/** When pending sales were last read through. */
	checkedAt: number
	hold: Hold | null
	/** What was still pending then. */
	pending: PendingEntry[]
}

export const getPendingState = async (userId: number): Promise<PendingState> => {
	await restored(userId)
	const db = await openDb()
	const state = await done<PendingState | undefined>(
		db.transaction("scans").objectStore("scans").get(scanKey(userId, "pending")),
	)
	return { checkedAt: 0, hold: null, pending: [], ...state }
}

export const setPendingState = async (userId: number, state: PendingState): Promise<void> => {
	await restored(userId)
	const db = await openDb()
	const tx = db.transaction("scans", "readwrite")
	tx.objectStore("scans").put(state, scanKey(userId, "pending"))
	await committed(tx)
}

// Cached, as the transactions page asks for it several ways at once.
let cached: { userId: number; records: Promise<SpendRecord[]> } | null = null
let dropTimer: ReturnType<typeof setTimeout> | undefined
const CACHE_IDLE = 5 * 60e3

/** How many were already stored, so catching up knows where it left off, and whether any is new or different. */
export const putRecords = async (
	records: readonly SpendRecord[],
): Promise<{ known: number; changed: boolean }> => {
	if (!records.length) {
		return { known: 0, changed: false }
	}

	await Promise.all([...new Set(records.map((record) => record.userId))].map(restored))
	const db = await openDb()
	const tx = db.transaction("transactions", "readwrite")
	const store = tx.objectStore("transactions")
	const read = (record: SpendRecord) => done<SpendRecord | undefined>(store.get([record.userId, record.id]))
	const pairs = await Promise.all(
		records.map(async (record) => {
			const stored = await read(record)

			if (!stored || stored.kind === record.kind) {
				return { record, before: stored }
			}

			const other = { ...record, id: otherKindId(record) }
			return { record: other, before: await read(other) }
		}),
	)
	const changed = pairs
		.filter(({ record, before }) => !sameRecord(record, before))
		.map(({ record }) => record)

	for (const record of changed) {
		store.put(record)
	}

	await committed(tx)

	if (changed.length) {
		keepCached(changed)
	}

	return { known: pairs.filter(({ before }) => before !== undefined).length, changed: changed.length > 0 }
}

const sameRecord = (record: SpendRecord, stored: SpendRecord | undefined): boolean => {
	const keys = Object.keys(record) as (keyof SpendRecord)[]
	return (
		!!stored &&
		keys.length === Object.keys(stored).length &&
		keys.every((key) => record[key] === stored[key])
	)
}

/** The cached history with these in it, as reading it all again after each page is slow. */
const keepCached = (changed: readonly SpendRecord[]): void => {
	const before = cached

	if (!before) {
		return
	}

	const records = before.records.then((list) => {
		const byId = new Map(list.map((record) => [record.id, record]))

		for (const record of changed) {
			if (record.userId === before.userId) {
				byId.set(record.id, record)
			}
		}

		return [...byId.values()].toSorted((a, b) => a.at - b.at)
	})

	cached = { userId: before.userId, records }
	dropCachedIfFailed(records)
}

const dropCachedIfFailed = (records: Promise<SpendRecord[]>): void => {
	records.catch(() => {
		if (cached?.records === records) {
			cached = null
		}
	})
}

/** Buying your own item makes a purchase and a sale with one token; the second one read keeps both. */
export const otherKindId = (record: SpendRecord): string => `${record.id}:${record.kind}`

// Dev builds only: a made up history set from the service worker's console, for screenshots.
export const devRecords = (): SpendRecord[] | null =>
	__DEV__
		? ((globalThis as { __btrFakeSpending?: { records: SpendRecord[] } }).__btrFakeSpending?.records ??
			null)
		: null

/** Oldest first. */
export const getRecords = (userId: number): Promise<SpendRecord[]> => {
	const fake = devRecords()

	if (fake) {
		return Promise.resolve(fake)
	}

	if (cached?.userId !== userId) {
		const records = Promise.all([openDb(), restored(userId)]).then(([db]) =>
			done<SpendRecord[]>(
				db
					.transaction("transactions")
					.objectStore("transactions")
					.index("time")
					.getAll(IDBKeyRange.bound([userId, -Infinity], [userId, Infinity])),
			),
		)

		cached = { userId, records }
		dropCachedIfFailed(records)
	}

	clearTimeout(dropTimer)
	dropTimer = setTimeout(() => (cached = null), CACHE_IDLE)
	return cached.records
}
