import type { StoredPayload } from "@/platform/settings/store"
import type { ErrorEntry } from "@/platform/errorLog"
import type { RateLimits } from "@/platform/rateLimit"
import type { BlogPost } from "@/platform/messages"
import type { UnfriendAlerts } from "@/features/activity/unfriendAlert"
import type { ActivityChange } from "@/features/activity/changes"
import type { InventoryIndex } from "@/features/itemFacts/parse"
import type { NoteBook } from "@/features/profile/noteBook"
import type { ScanStatus } from "@/features/spending/data"
import type { LiveTotals } from "@/features/spending/insightsSource"
import type { PaceState } from "@/features/spending/pace"
import type { BackupChunk, HistoryBackup } from "@/features/spending/backup"
import type { StoredRecord } from "@/platform/localStorage"
import { readStored } from "@/platform/storedValues"
import type { UserId } from "@/api/ids"

export interface ActivityLevel {
	level: number
	bytes: number
	limitBytes: number
}

export interface ActivityProgress {
	done: number
	total: number
	running: boolean
	/** When a finished check ended, so the same totals still count as a change. */
	at?: number
}

/** Every chrome.storage.local key the extension uses, with the shape it stores. */
export interface StorageValues {
	/** Settings that differ from their default. See src/platform/settings/store.ts. */
	btrSettings: StoredPayload
	/** The settings format before btrSettings, kept as a way back. */
	settings: unknown
	btrSyncJoined: boolean
	errorLog: ErrorEntry[]
	/** Kept current by the background. */
	permissionsMissing: boolean
	/** The write guard's test switch in src/api/guard.ts. */
	blockWrites: boolean
	rateLimits: RateLimits
	/** The versions a waiting What's New card covers. */
	whatsNew: { from: string; to: string }
	profileNotes: NoteBook
	unfriendAlerts: UnfriendAlerts
	spendingScan: ScanStatus
	spendingPace: PaceState
	spendingLive: LiveTotals
	/** Which kinds of transactions the history has, as Roblox's flags. */
	spendingTypes: { userId: UserId; at: number; flags: Record<string, unknown> }
	activityChanged: ActivityChange
	activityLevel: ActivityLevel
	activityLevelDismissed: number
	activityForceProgress: ActivityProgress
	/** When Roblox last sent a live change notice. */
	assetOwnershipChangedAt: number
	voiceChangedAt: number
	/** The last balance a tab learned, so the others can follow it without asking. */
	robuxBalance: { userId: UserId; robux: number; at: number }
	cachedBlogFeedV3: BlogPost[]
	blogFeedFetchedAt: number
	/** An older cache that is only ever removed. */
	cachedBlogFeedV2: unknown
	/** Only ever removed. Presence history moved to the database. */
	presencePrunedAt: unknown
	[key: `presence:${number}`]: unknown
	[key: `avatarInventoryTimes.${number}`]: InventoryIndex
	/** The transaction history's backup from src/features/spending/backup.ts and when it was saved. */
	[key: `spendingBackup:${number}`]: HistoryBackup
	[key: `spendingBackupAt:${number}`]: number
	[key: `spendingBackupChunk:${number}:${number}`]: BackupChunk
	/** Only ever removed. Drawn pictures moved to the database in src/features/site/drawnPictures.ts. */
	[key: `drawnPicture:${string}`]: unknown
	drawnPictures: unknown
	/** btrLocalStorage's values, one key per group of src/platform/localValues.ts. */
	[key: `localValues.${string}`]: StoredRecord
	localValuesSweptAt: number
}

export type StorageKey = keyof StorageValues

export const PERMISSIONS_MISSING_KEY = "permissionsMissing" satisfies StorageKey

export type StoredItems<K extends StorageKey> = { [P in K]?: StorageValues[P] }

export interface StorageChange<V> {
	oldValue?: V
	newValue?: V
}

export type StorageChanges<K extends StorageKey> = { [P in K]?: StorageChange<StorageValues[P]> }

const area = () => chrome.storage.local

// Callbacks because Firefox's chrome namespace under MV2 returns no promises.
const warnIfFailed = (what: string) => {
	const error = chrome.runtime.lastError

	if (error) {
		console.warn(`[btr] storage ${what} failed`, error.message)
	}
}

const done = (what: string, resolve: () => void) => () => {
	warnIfFailed(what)
	resolve()
}

const listOf = <K extends StorageKey>(keys: K | readonly K[]): K[] =>
	typeof keys === "string" ? [keys] : [...keys]

/** A value that doesn't read is left out, as if nothing were stored. */
const readItems = <K extends StorageKey>(keys: readonly K[], data: Record<string, unknown> = {}) => {
	const items: StoredItems<K> = {}

	for (const key of keys) {
		const value = key in data ? readStored(key, data[key]) : null

		if (value !== null) {
			items[key] = value
		}
	}

	return items
}

/** Typed chrome.storage.local. A failed read finds nothing and a failed write is only warned about. */
export const storage = {
	get<K extends StorageKey>(keys: K | readonly K[]): Promise<StoredItems<K>> {
		const list = listOf(keys)

		return new Promise((resolve) =>
			area().get(list, (data) => {
				warnIfFailed("read")
				resolve(readItems(list, data))
			}),
		)
	},

	/** For callers that must tell a failed read from nothing stored. */
	getOrThrow<K extends StorageKey>(keys: K | readonly K[]): Promise<StoredItems<K>> {
		const list = listOf(keys)

		return new Promise((resolve, reject) =>
			area().get(list, (data) => {
				const error = chrome.runtime.lastError
				return error ? reject(new Error(error.message)) : resolve(readItems(list, data))
			}),
		)
	},

	/** Everything stored, for code that walks keys of its own prefix. */
	getAll(): Promise<Record<string, unknown>> {
		return new Promise((resolve) =>
			area().get(null, (data) => {
				warnIfFailed("read")
				resolve(data ?? {})
			}),
		)
	},

	set<K extends StorageKey>(key: K, value: StorageValues[K]): Promise<void> {
		return new Promise((resolve) => area().set({ [key]: value }, done("write", resolve)))
	},

	/** For callers that retry or report a failed write. */
	setOrThrow<K extends StorageKey>(key: K, value: StorageValues[K]): Promise<void> {
		return new Promise((resolve, reject) =>
			area().set({ [key]: value }, () => {
				const error = chrome.runtime.lastError
				return error ? reject(new Error(error.message)) : resolve()
			}),
		)
	},

	/** Several keys in one write, so other tabs see them change together. */
	setMany(items: Partial<StorageValues>): Promise<void> {
		return new Promise((resolve) => area().set(items, done("write", resolve)))
	},

	remove(keys: StorageKey | readonly StorageKey[]): Promise<void> {
		return new Promise((resolve) =>
			area().remove<Record<string, unknown>>(
				typeof keys === "string" ? keys : [...keys],
				done("remove", resolve),
			),
		)
	},

	/** Includes changes from other tabs. Stops when the signal aborts. Values that don't read are left out. */
	onChanged<K extends StorageKey>(
		keys: K | readonly K[],
		fn: (changes: StorageChanges<K>) => void,
		{ signal }: { signal?: AbortSignal | undefined } = {},
	): () => void {
		const list = listOf(keys)

		const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
			if (areaName !== "local" || !list.some((key) => key in changes)) {
				return
			}

			const read: StorageChanges<K> = {}

			for (const key of list) {
				const change = changes[key]

				if (change) {
					const oldValue = readStored(key, change.oldValue)
					const newValue = readStored(key, change.newValue)
					read[key] = {
						...(oldValue !== null && { oldValue }),
						...(newValue !== null && { newValue }),
					}
				}
			}

			fn(read)
		}

		if (signal?.aborted) {
			return () => {}
		}

		chrome.storage.onChanged.addListener(listener)

		const stop = () => {
			chrome.storage.onChanged.removeListener(listener)
			signal?.removeEventListener("abort", stop)
		}

		signal?.addEventListener("abort", stop, { once: true })
		return stop
	},
}
