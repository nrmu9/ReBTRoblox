import { arrayOf, asRecord, bool, isId, isRecord, num, str } from "@/api/check"
import { ids, recordOf, type Reader } from "@/platform/pageLocalValues"
import type { StoredPayload } from "@/platform/settings/store"
import type { ErrorEntry } from "@/platform/errorLog"
import type { BlogPost } from "@/platform/messages"
import type { UnfriendAlert } from "@/features/activity/unfriendAlert"
import type { ActivityChange } from "@/features/activity/store"
import type { InventoryIndex, SortState } from "@/features/itemFacts/parse"
import type { NoteBook } from "@/features/profile/noteBook"
import type { ScanStatus } from "@/features/spending/data"
import type { LiveTotals } from "@/features/spending/insightsSource"
import type { PaceState } from "@/features/spending/pace"
import type { BackupChunk, HistoryBackup } from "@/features/spending/backup"
import type { StoredEntry, StoredRecord } from "@/platform/localStorage"
import type { ActivityLevel, ActivityProgress, StorageKey, StorageValues } from "@/platform/extensionStorage"

// A reader per chrome.storage.local key, for values on their way out of src/platform/extensionStorage.ts.
// Only type imports from elsewhere: extensionStorage loads this first, before any feature is ready.

type TemplateKey =
	| `presence:${number}`
	| `avatarInventoryTimes.${number}`
	| `spendingBackup:${number}`
	| `spendingBackupAt:${number}`
	| `spendingBackupChunk:${number}:${number}`
	| `drawnPicture:${string}`
	| `localValues.${string}`

type FixedKey = Exclude<StorageKey, TemplateKey>

const def = <K extends StorageKey>(read: Reader<StorageValues[K]>): Reader<unknown> => read

/** For keys that are only ever removed. */
const anything: Reader<unknown> = (value) => value

const readPayload: Reader<StoredPayload> = (value) => {
	const values = isRecord(value) ? asRecord(value["values"]) : null
	const format = isRecord(value) ? num(value["format"]) : null
	const savedAt = isRecord(value) ? num(value["savedAt"]) : null

	return values && format !== null ? { format, values, ...(savedAt !== null && { savedAt }) } : null
}

const readErrorEntry: Reader<ErrorEntry> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const at = num(value["at"])
	const where = str(value["where"])
	const message = str(value["message"])
	const stack = str(value["stack"])
	const page = str(value["page"])
	const count = num(value["count"])
	const first = num(value["first"])
	const version = str(value["version"])

	return at !== null && where !== null && message !== null && count !== null && version !== null
		? {
				at,
				where,
				message,
				...(stack !== null && { stack }),
				...(page !== null && { page }),
				count,
				...(first !== null && { first }),
				version,
			}
		: null
}

const readBlogPost: Reader<BlogPost> = (value) => {
	const url = isRecord(value) ? str(value["url"]) : null
	const date = isRecord(value) ? str(value["date"]) : null
	const title = isRecord(value) ? str(value["title"]) : null
	const desc = isRecord(value) ? str(value["desc"]) : null

	return url !== null && date !== null && title !== null && desc !== null
		? { url, date, title, desc }
		: null
}

const readUnfriendAlert: Reader<UnfriendAlert> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const { userId } = value
	const name = str(value["name"])
	const displayName = str(value["displayName"])
	const blocked = bool(value["blocked"])
	const at = num(value["at"])

	return isId(userId) && name !== null && displayName !== null && at !== null
		? { userId, name, displayName, ...(blocked !== null && { blocked }), at }
		: null
}

/** The earnings fields came later. Missing ones read as not done yet. */
const readScanStatus: Reader<ScanStatus> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const userId = num(value["userId"])
	const at = num(value["at"])
	const flag = (key: string) => bool(value[key]) ?? false
	const total = (key: string) => num(value[key]) ?? 0

	return userId !== null && at !== null
		? {
				userId,
				scanning: flag("scanning"),
				complete: flag("complete"),
				reachedLimit: flag("reachedLimit"),
				purchases: total("purchases"),
				earningsComplete: flag("earningsComplete"),
				earningsReachedLimit: flag("earningsReachedLimit"),
				sales: total("sales"),
				at,
			}
		: null
}

const readPace: Reader<PaceState> = (value) => {
	const restUntil = isRecord(value) ? num(value["restUntil"]) : null
	const turnedAway = isRecord(value) ? num(value["turnedAway"]) : null
	return restUntil !== null && turnedAway !== null ? { restUntil, turnedAway } : null
}

const TOTALS_WINDOWS = ["Day", "Week", "Month"] as const satisfies ReadonlyArray<keyof LiveTotals["totals"]>

const readLive: Reader<LiveTotals> = (value) => {
	const stored = isRecord(value) ? asRecord(value["totals"]) : null

	if (!isRecord(value) || !stored) {
		return null
	}

	const userId = num(value["userId"])
	const at = num(value["at"])
	const robux = num(value["robux"])
	const totals: LiveTotals["totals"] = {}

	for (const window of TOTALS_WINDOWS) {
		const total = asRecord(stored[window])

		if (total) {
			totals[window] = total
		}
	}

	return userId !== null && at !== null && robux !== null ? { userId, at, robux, totals } : null
}

const readSpendingTypes: Reader<StorageValues["spendingTypes"]> = (value) => {
	const userId = isRecord(value) ? num(value["userId"]) : null
	const at = isRecord(value) ? num(value["at"]) : null
	const flags = isRecord(value) ? asRecord(value["flags"]) : null
	return userId !== null && at !== null && flags ? { userId, at, flags } : null
}

const readChange: Reader<ActivityChange> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const everyone = value["users"] === null
	const users = everyone ? null : ids(value["users"])
	const at = num(value["at"])
	const presence = ids(value["presence"])
	const extended = ids(value["extended"])
	const events = ids(value["events"])

	return (everyone || users) && at !== null
		? {
				users,
				at,
				...(presence && { presence }),
				...(extended && { extended }),
				...(events && { events }),
			}
		: null
}

const readLevel: Reader<ActivityLevel> = (value) => {
	const level = isRecord(value) ? num(value["level"]) : null
	const bytes = isRecord(value) ? num(value["bytes"]) : null
	const limitBytes = isRecord(value) ? num(value["limitBytes"]) : null
	return level !== null && bytes !== null && limitBytes !== null ? { level, bytes, limitBytes } : null
}

const readProgress: Reader<ActivityProgress> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const done = num(value["done"])
	const total = num(value["total"])
	const running = bool(value["running"])
	const at = num(value["at"])

	return done !== null && total !== null && running !== null
		? { done, total, running, ...(at !== null && { at }) }
		: null
}

const readTime = (value: unknown): number | null => (value === null ? null : num(value))

const readTimes: Reader<[number | null, number | null]> = (value) =>
	Array.isArray(value) && value.every((time) => time === null || num(time) !== null)
		? [readTime(value[0]), readTime(value[1])]
		: null

/** As lenient as the check it replaced, which looked only at the heads. */
const readSort: Reader<SortState> = (value) => {
	const heads = isRecord(value) ? arrayOf(value["heads"], str) : null
	return heads && isRecord(value)
		? { heads, complete: value["complete"] === true, cursor: str(value["cursor"]) }
		: null
}

const readInventoryIndex: Reader<InventoryIndex> = (value) => {
	const sorts = isRecord(value) ? asRecord(value["sorts"]) : null
	const recentAdded = sorts && readSort(sorts["recentAdded"])
	const recentEquipped = sorts && readSort(sorts["recentEquipped"])
	const times = isRecord(value) ? recordOf(readTimes)(value["times"]) : null
	const checkedAt = isRecord(value) ? num(value["checkedAt"]) : null

	return recentAdded && recentEquipped && times && checkedAt !== null
		? { times, sorts: { recentAdded, recentEquipped }, checkedAt }
		: null
}

/** The scan states stay unread here. The scans store reads them once restored. */
const readBackup: Reader<HistoryBackup> = (value) => {
	const count = isRecord(value) ? num(value["count"]) : null

	if (!isRecord(value) || count === null) {
		return null
	}

	const savedAt = num(value["savedAt"]) ?? 0
	const scans = asRecord(value["scans"]) ?? {}
	const data = str(value["data"])
	const years = recordOf(str)(value["years"])

	return value["version"] === 1 && data !== null
		? { version: 1, savedAt, count, scans, data }
		: value["version"] === 2 && years
			? { version: 2, savedAt, count, scans, years }
			: null
}

const readChunk: Reader<BackupChunk> = (value) => {
	const count = isRecord(value) ? num(value["count"]) : null
	const sig = isRecord(value) ? str(value["sig"]) : null
	const data = isRecord(value) ? str(value["data"]) : null
	return count !== null && sig !== null && data !== null ? { count, sig, data } : null
}

const readEntry: Reader<StoredEntry> = (value) => {
	if (!isRecord(value) || !("value" in value)) {
		return null
	}

	const expires = value["expires"]
	return typeof expires === "number" && Number.isSafeInteger(expires)
		? { value: value["value"], expires }
		: { value: value["value"] }
}

/** btrLocalStorage's records. Entries that don't read are left out. */
export const readLocalRecord: Reader<StoredRecord> = recordOf(readEntry)

const FIXED: { [K in FixedKey]: Reader<StorageValues[K]> } = {
	btrSettings: readPayload,
	settings: anything,
	btrSyncJoined: bool,
	errorLog: (value) => arrayOf(value, readErrorEntry),
	permissionsMissing: bool,
	blockWrites: bool,
	rateLimits: recordOf(num),
	whatsNew: (value) => {
		const from = isRecord(value) ? str(value["from"]) : null
		const to = isRecord(value) ? str(value["to"]) : null
		return from !== null && to !== null ? { from, to } : null
	},
	profileNotes: recordOf<NonNullable<NoteBook[string]>>(asRecord),
	unfriendAlerts: recordOf((list) => arrayOf(list, readUnfriendAlert)),
	spendingScan: readScanStatus,
	spendingPace: readPace,
	spendingLive: readLive,
	spendingTypes: readSpendingTypes,
	activityChanged: readChange,
	activityLevel: readLevel,
	activityLevelDismissed: num,
	activityForceProgress: readProgress,
	assetOwnershipChangedAt: num,
	voiceChangedAt: num,
	cachedBlogFeedV3: (value) => arrayOf(value, readBlogPost),
	blogFeedFetchedAt: num,
	cachedBlogFeedV2: anything,
	presencePrunedAt: anything,
	drawnPictures: anything,
	localValuesSweptAt: num,
}

/** Keys built from a prefix, by that prefix. No prefix may start another. */
const TEMPLATES: Array<[prefix: string, read: Reader<unknown>]> = [
	["presence:", def<`presence:${number}`>(anything)],
	["avatarInventoryTimes.", def<`avatarInventoryTimes.${number}`>(readInventoryIndex)],
	["spendingBackup:", def<`spendingBackup:${number}`>(readBackup)],
	["spendingBackupAt:", def<`spendingBackupAt:${number}`>(num)],
	["spendingBackupChunk:", def<`spendingBackupChunk:${number}:${number}`>(readChunk)],
	["drawnPicture:", def<`drawnPicture:${string}`>(anything)],
	["localValues.", def<`localValues.${string}`>(readLocalRecord)],
]

/** Null for a value that doesn't read. */
export const readStored = <K extends StorageKey>(key: K, value: unknown): StorageValues[K] | null => {
	const fixed: Partial<Record<string, Reader<unknown>>> = FIXED
	const read = fixed[key] ?? TEMPLATES.find(([prefix]) => key.startsWith(prefix))?.[1]
	return (read?.(value) ?? null) as StorageValues[K] | null
}
