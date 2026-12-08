import type { TransactionRecord } from "@/api/endpoints/transactions"
import { SPEND_KINDS, type SpendKind, type SpendRecord } from "@/features/spending/data"
import { isEarnKind, type EarnKind, type Hold, type PendingEntry } from "@/features/spending/earnData"
import { isMoveKind, isMovedKind, type MoveKind } from "@/features/spending/moveData"
import { storage } from "@/platform/extensionStorage"
import { defineDb } from "@/platform/dbDef"
import { openDb as open, optionals, type Database } from "@/platform/idb"
import { isOneOf } from "@/platform/pageInput"
import {
	backupAtKey,
	backupChunkKey,
	backupKey,
	decodeBackup,
	encodeChunk,
	planBackup,
} from "@/features/spending/backup"
import { isRecord } from "@/platform/pageInput"

export type ScanKind = SpendKind | EarnKind | MoveKind

// IndexedDB, as a heavy spender's thousands of purchases outgrow extension storage.

export interface ScanState {
	/** Where an unfinished run picks up, or null if none is under way. */
	cursor: string | null
	/** The unfinished run is catching up on new transactions and stops at what was read before. */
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

export const pageTimes = (page: readonly TransactionRecord[]): { newest: number; oldest: number } | null => {
	const times = page.flatMap((raw) => {
		const at = raw.created === undefined ? Number.NaN : Date.parse(raw.created)
		return Number.isFinite(at) ? [at] : []
	})

	return times.length ? { newest: Math.max(...times), oldest: Math.min(...times) } : null
}

/**
 * A catch-up ends at a page with a record already stored, or one reaching back to what was read before.
 * The second case covers kinds with few records, like trades that only ever gave Robux.
 */
export const caughtUp = (known: number, oldest: number | undefined, seenTo: number | undefined): boolean =>
	known > 0 || (oldest !== undefined && seenTo !== undefined && oldest <= seenTo)

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

const isText = (value: unknown): value is string => typeof value === "string"

const isRecordKind = (kind: unknown): kind is SpendRecord["kind"] =>
	isOneOf(kind, SPEND_KINDS) || (typeof kind === "string" && (isEarnKind(kind) || isMovedKind(kind)))

const isScanKind = (kind: string): kind is ScanKind =>
	isOneOf(kind, SPEND_KINDS) || isEarnKind(kind) || isMoveKind(kind)

export const readSpendRecord = (json: unknown): SpendRecord | null => {
	if (!isRecord(json)) {
		return null
	}

	const { userId, id, kind, at, robux } = json
	const rest = optionals<Omit<SpendRecord, "userId" | "id" | "kind" | "at" | "robux">>(json, {
		itemId: isNumber,
		itemName: isText,
		itemType: isText,
		creatorId: isNumber,
		creatorType: (type): type is "User" | "Group" => type === "User" || type === "Group",
		creatorName: isText,
		universeId: isNumber,
		placeId: isNumber,
		gameName: isText,
		transferId: isText,
		refund: (refund): refund is true => refund === true,
	})

	return rest && isNumber(userId) && isText(id) && isRecordKind(kind) && isNumber(at) && isNumber(robux)
		? { userId, id, kind, at, robux, ...rest }
		: null
}

/** What a stored state has of ScanState. A missing or unreadable field takes newScanState's. */
export const readScanState = (json: unknown): Partial<ScanState> => {
	if (!isRecord(json)) {
		return {}
	}

	const { cursor, catchingUp, complete, reachedLimit, checkedAt, failedRuns, version, seenTo, runNewest } =
		json
	const flag = (value: unknown): value is boolean => typeof value === "boolean"

	return {
		...(cursor === null || isText(cursor) ? { cursor } : {}),
		...(flag(catchingUp) ? { catchingUp } : {}),
		...(flag(complete) ? { complete } : {}),
		...(flag(reachedLimit) ? { reachedLimit } : {}),
		...(isNumber(checkedAt) ? { checkedAt } : {}),
		...(isNumber(failedRuns) ? { failedRuns } : {}),
		...(isNumber(version) ? { version } : {}),
		...(isNumber(seenTo) ? { seenTo } : {}),
		...(isNumber(runNewest) ? { runNewest } : {}),
	}
}

const readPendingEntry = (json: unknown): PendingEntry | null =>
	isRecord(json) && isNumber(json["at"]) && isNumber(json["robux"])
		? { at: json["at"], robux: json["robux"] }
		: null

const readHold = (json: unknown): Hold | null =>
	isRecord(json) && isNumber(json["min"]) && (json["max"] === null || isNumber(json["max"]))
		? { min: json["min"], max: json["max"] }
		: null

/** What a stored state has of PendingState. A missing or unreadable field takes the default. */
export const readPendingState = (json: unknown): Partial<PendingState> => {
	if (!isRecord(json)) {
		return {}
	}

	const { checkedAt, hold, pending } = json

	return {
		...(isNumber(checkedAt) ? { checkedAt } : {}),
		...(hold === null ? { hold } : readHold(hold) ? { hold: readHold(hold) } : {}),
		...(Array.isArray(pending)
			? { pending: pending.flatMap((entry) => readPendingEntry(entry) ?? []) }
			: {}),
	}
}

const SPENDING_DB = defineDb({
	name: "rebtroblox-spending",
	version: 2,
	stores: {
		transactions: {
			read: readSpendRecord,
			keyPath: ["userId", "id"],
			indexes: { time: ["userId", "at"], kind: ["userId", "kind"] },
		},
		// Each kind's ScanState and the PendingState, by scanKey.
		scans: { read: (value: unknown): unknown => value },
	},
})

const openDb = (): Promise<Database<typeof SPENDING_DB.stores>> => open(SPENDING_DB)

const scanKey = (userId: number, kind: ScanKind | "pending") => `${userId}:${kind}`
const userScans = (userId: number) => IDBKeyRange.bound(`${userId}:`, `${userId}:￿`)
const kindOfKey = (userId: number, key: IDBValidKey) => String(key).slice(String(userId).length + 1)

/** Puts the backup back when the database has nothing for this user, as after the browser cleared it. */
const restoreBackup = async (userId: number): Promise<void> => {
	const db = await openDb()
	const keys = await db.transaction("scans").store("scans").getAllKeys(userScans(userId))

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
		tx.store("transactions").put(record)
	}

	for (const [kind, state] of Object.entries(backup.scans)) {
		if (isScanKind(kind)) {
			tx.store("scans").put(state, scanKey(userId, kind))
		}
	}

	await tx.committed()
	cached = null
}

const restoring = new Map<number, Promise<void>>()

// Runs once per user per background start. A failed restore falls back to an ordinary first read.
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

/** Rereads and packs the whole history, so the caller decides how often. */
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
	const state = await db.transaction("scans").store("scans").get(scanKey(userId, kind))
	return { ...newScanState(), ...readScanState(state) }
}

export const getScanStates = async (userId: number): Promise<Partial<Record<ScanKind, ScanState>>> => {
	await restored(userId)
	const store = (await openDb()).transaction("scans").store("scans")
	const scans: Partial<Record<ScanKind, ScanState>> = {}

	for (const [key, state] of await store.entries(userScans(userId))) {
		const kind = kindOfKey(userId, key)

		if (isScanKind(kind)) {
			scans[kind] = { ...newScanState(), ...readScanState(state) }
		}
	}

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
	const index = (await openDb()).transaction("transactions").store("transactions").index("kind")
	return index.count([userId, kind])
}

export const setScanState = async (userId: number, kind: ScanKind, state: ScanState): Promise<void> => {
	await restored(userId)
	const db = await openDb()
	const tx = db.transaction("scans", "readwrite")
	tx.store("scans").put(state, scanKey(userId, kind))
	await tx.committed()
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
	const state = await db.transaction("scans").store("scans").get(scanKey(userId, "pending"))
	return { checkedAt: 0, hold: null, pending: [], ...readPendingState(state) }
}

export const setPendingState = async (userId: number, state: PendingState): Promise<void> => {
	await restored(userId)
	const db = await openDb()
	const tx = db.transaction("scans", "readwrite")
	tx.store("scans").put(state, scanKey(userId, "pending"))
	await tx.committed()
}

// Cached, as the transactions page asks for it several ways at once.
let cached: { userId: number; records: Promise<SpendRecord[]> } | null = null
let dropTimer: ReturnType<typeof setTimeout> | undefined
const CACHE_IDLE = 5 * 60e3

/** Counts records already stored, so a catch-up knows where it left off. Also says whether any is new or different. */
export const putRecords = async (
	records: readonly SpendRecord[],
): Promise<{ known: number; changed: boolean }> => {
	if (!records.length) {
		return { known: 0, changed: false }
	}

	await Promise.all([...new Set(records.map((record) => record.userId))].map(restored))
	const db = await openDb()
	const tx = db.transaction("transactions", "readwrite")
	const store = tx.store("transactions")
	const read = (record: SpendRecord) => store.get([record.userId, record.id])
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

	await tx.committed()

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

/** Updates the cached history in place, as reading it all again after each page is slow. */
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

/** Buying your own item makes a purchase and a sale with one token. The second one read gets this id so both are kept. */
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
			db
				.transaction("transactions")
				.store("transactions")
				.index("time")
				.getAll(IDBKeyRange.bound([userId, -Infinity], [userId, Infinity])),
		)

		cached = { userId, records }
		dropCachedIfFailed(records)
	}

	clearTimeout(dropTimer)
	dropTimer = setTimeout(() => (cached = null), CACHE_IDLE)
	return cached.records
}
