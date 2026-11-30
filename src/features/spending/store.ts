import type { SpendKind, SpendRecord } from "@/features/spending/data"
import type { EarnKind, Hold, PendingEntry } from "@/features/spending/earnData"

export type ScanKind = SpendKind | EarnKind

// IndexedDB, as a heavy spender's thousands of purchases outgrow extension storage.

export interface ScanState {
	/** Where an unfinished run picks up, or null if none is under way. */
	cursor: string | null
	/** The unfinished run is catching up on new transactions, and stops at one it already has. */
	catchingUp: boolean
	/** The whole history has been read once. */
	complete: boolean
	/** Roblox stopped paging before the end of the history. */
	reachedLimit: boolean
	/** When a run last finished. */
	checkedAt: number
	/** Runs in a row that ended on Roblox failing at the same cursor. */
	failedRuns: number
}

export const newScanState = (): ScanState => ({
	cursor: null,
	catchingUp: false,
	complete: false,
	reachedLimit: false,
	checkedAt: 0,
	failedRuns: 0,
})

const DB_NAME = "rebtroblox-spending"

let dbPromise: Promise<IDBDatabase> | null = null

const openDb = (): Promise<IDBDatabase> =>
	(dbPromise ??= new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1)

		req.onupgradeneeded = (ev) => {
			const db = req.result

			if (ev.oldVersion < 1) {
				const records = db.createObjectStore("transactions", { keyPath: ["userId", "id"] })
				records.createIndex("time", ["userId", "at"])
				// Each kind's ScanState, by "userId:kind".
				db.createObjectStore("scans")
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

export const getScanState = async (userId: number, kind: ScanKind): Promise<ScanState> => {
	const db = await openDb()
	const state = await done<ScanState | undefined>(
		db.transaction("scans").objectStore("scans").get(scanKey(userId, kind)),
	)
	return { ...newScanState(), ...state }
}

export const setScanState = async (userId: number, kind: ScanKind, state: ScanState): Promise<void> => {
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
	const db = await openDb()
	const state = await done<PendingState | undefined>(
		db.transaction("scans").objectStore("scans").get(scanKey(userId, "pending")),
	)
	return { checkedAt: 0, hold: null, pending: [], ...state }
}

export const setPendingState = async (userId: number, state: PendingState): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("scans", "readwrite")
	tx.objectStore("scans").put(state, scanKey(userId, "pending"))
	await committed(tx)
}

// Cached, as the transactions page asks for it several ways at once.
let cached: { userId: number; records: Promise<SpendRecord[]> } | null = null

/** Returns how many were already stored, so catching up knows where it left off. */
export const putRecords = async (records: readonly SpendRecord[]): Promise<number> => {
	if (!records.length) {
		return 0
	}

	const db = await openDb()
	const tx = db.transaction("transactions", "readwrite")
	const store = tx.objectStore("transactions")
	const known = await Promise.all(records.map((record) => done(store.getKey([record.userId, record.id]))))

	for (const record of records) {
		store.put(record)
	}

	await committed(tx)
	cached = null
	return known.filter((key) => key !== undefined).length
}

/** Oldest first. */
export const getRecords = (userId: number): Promise<SpendRecord[]> => {
	if (cached?.userId !== userId) {
		const records = openDb().then((db) =>
			done<SpendRecord[]>(
				db
					.transaction("transactions")
					.objectStore("transactions")
					.index("time")
					.getAll(IDBKeyRange.bound([userId, -Infinity], [userId, Infinity])),
			),
		)

		cached = { userId, records }
		records.catch(() => {
			if (cached?.records === records) {
				cached = null
			}
		})
	}

	return cached.records
}
