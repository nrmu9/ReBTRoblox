import type { StoredPayload } from "@/platform/settings/store"
import type { ErrorEntry } from "@/platform/errorLog"
import type { RateLimits } from "@/platform/rateLimit"
import type { BlogPost } from "@/platform/messages"
import type { UnfriendAlerts } from "@/features/activity/unfriendAlert"
import type { PresenceSegment } from "@/features/activity/presence"
import type { ActivityChange } from "@/features/activity/store"
import type { InventoryIndex } from "@/features/itemFacts/parse"
import type { NoteBook } from "@/features/profile/noteBook"
import type { ScanStatus } from "@/features/spending/data"
import type { LiveTotals } from "@/features/spending/insightsSource"
import type { PaceState } from "@/features/spending/pace"
import type { BackupChunk, HistoryBackup } from "@/features/spending/backup"
import type { StoredRecord } from "@/platform/localStorage"

/** `look` fingerprints the outfit shown so a change of clothes draws it again. */
export interface DrawnPicture {
	look: string
	url: string
}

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
	spendingTypes: { userId: number; at: number; flags: Record<string, unknown> }
	activityChanged: ActivityChange
	activityLevel: ActivityLevel
	activityLevelDismissed: number
	activityForceProgress: ActivityProgress
	/** When Roblox last sent a live change notice. */
	assetOwnershipChangedAt: number
	voiceChangedAt: number
	cachedBlogFeedV3: BlogPost[]
	blogFeedFetchedAt: number
	/** An older cache that is only ever removed. */
	cachedBlogFeedV2: unknown
	/** Only ever removed. Presence history moved to the database. */
	presencePrunedAt: number
	[key: `presence:${number}`]: PresenceSegment[]
	[key: `avatarInventoryTimes.${number}`]: InventoryIndex
	/** The transaction history's backup from src/features/spending/backup.ts and when it was saved. */
	[key: `spendingBackup:${number}`]: HistoryBackup
	[key: `spendingBackupAt:${number}`]: number
	[key: `spendingBackupChunk:${number}:${number}`]: BackupChunk
	/** Pictures drawn for ones Roblox blocked, keyed by what they show. See src/features/site/missingPictures.ts. */
	[key: `drawnPicture:${string}`]: DrawnPicture
	/** When each was last shown, so the oldest go first. */
	drawnPictures: Record<string, number>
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

/** Typed chrome.storage.local. A failed read finds nothing and a failed write is only warned about. */
export const storage = {
	get<K extends StorageKey>(keys: K | readonly K[]): Promise<StoredItems<K>> {
		return new Promise((resolve) =>
			area().get(keys as string | string[], (data) => {
				warnIfFailed("read")
				resolve((data ?? {}) as StoredItems<K>)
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

	/** Several keys in one write, so other tabs see them change together. */
	setMany(items: Partial<StorageValues>): Promise<void> {
		return new Promise((resolve) => area().set(items, done("write", resolve)))
	},

	remove(keys: StorageKey | readonly StorageKey[]): Promise<void> {
		return new Promise((resolve) => area().remove(keys as string | string[], done("remove", resolve)))
	},

	/** Includes changes from other tabs. Stops when the signal aborts. */
	onChanged<K extends StorageKey>(
		keys: K | readonly K[],
		fn: (changes: StorageChanges<K>) => void,
		{ signal }: { signal?: AbortSignal | undefined } = {},
	): () => void {
		const list: readonly string[] = typeof keys === "string" ? [keys] : keys

		const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
			if (areaName === "local" && list.some((key) => key in changes)) {
				fn(changes as StorageChanges<K>)
			}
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
