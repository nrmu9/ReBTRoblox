import { isRecord, str } from "@/api/check"
import { idsAt } from "@/features/activity/lists"
import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import type { ActivityUsage } from "@/features/activity/store"
import type { ActivityEvent, EventKind, EventOfKind } from "@/features/activity/events"
import { levelOf } from "@/features/activity/budget"
import { storage } from "@/platform/extensionStorage"
import { btrLocalStorage } from "@/platform/localStorage"
import { readLocal } from "@/platform/localValues"
import {
	LOCAL_KEYS,
	mergeLocal,
	mergeNotes,
	readLocalData,
	type LocalData,
} from "@/features/activity/localData"

// Page side of the activity database, which only the background opens.

// Here rather than beside the event types so main.js doesn't hold the event readers.
const ofKinds = <K extends EventKind>(events: readonly ActivityEvent[], kinds: readonly K[]) =>
	events.filter((event): event is EventOfKind<K> => kinds.some((kind) => kind === event.kind))

export const getActivityUsage = () => backgroundScript.ask("activityUsage")

/** Null clears all of it. */
export const clearActivityBefore = (before: number | null) => backgroundScript.ask("activityClear", before)

const LISTS = {
	watchedUsers: "profile.watchedUsers",
	trackedGames: "profile.trackedGames",
	trackedGroups: "profile.trackedGroups",
} as const

const NOTES_KEY = "profileNotes"

const localData = async (): Promise<LocalData> => {
	const notes = (await storage.get(NOTES_KEY))[NOTES_KEY] ?? {}
	const stored: LocalData["localStorage"] = {}
	await btrLocalStorage.ready

	for (const key of LOCAL_KEYS) {
		const value = btrLocalStorage.getItem(key)

		if (value !== null) {
			stored[key] = value
		}
	}

	return { profileNotes: notes, localStorage: stored }
}

/** How many notes it changed. */
const restoreLocal = async (local: LocalData): Promise<number> => {
	const notes = (await storage.get(NOTES_KEY))[NOTES_KEY] ?? {}
	const { book, changed } = mergeNotes(notes, local.profileNotes)

	if (changed) {
		await storage.set(NOTES_KEY, book)
	}

	await btrLocalStorage.ready

	for (const key of LOCAL_KEYS) {
		if (local.localStorage[key] !== undefined) {
			const merged = readLocal(
				key,
				mergeLocal(key, btrLocalStorage.getItem(key), local.localStorage[key]),
			)

			if (merged !== null) {
				btrLocalStorage.setItem(key, merged)
			}
		}
	}

	return changed
}

export const exportBackup = async (withSettings: boolean): Promise<Blob> => {
	const lists = Object.fromEntries(Object.entries(LISTS).map(([key, path]) => [key, idsAt(path)]))
	const parts: string[] = [
		`{"version":1,"exportedAt":${JSON.stringify(new Date().toISOString())},"lists":${JSON.stringify(lists)}`,
	]

	if (withSettings) {
		parts.push(`,"settings":${JSON.stringify(SETTINGS.serialize())}`)
		parts.push(`,"local":${JSON.stringify(await localData())}`)
	}

	for (const store of ["presence", "events"] as const) {
		parts.push(`,"${store}":[`)
		let after = 0
		let first = true

		for (;;) {
			const page = await backgroundScript.ask("activityExportPage", {
				store,
				after,
				limit: 5000,
			})

			// A missing page would otherwise end the file early and look complete.
			if (!page) {
				throw new Error("Activity data could not be read")
			}

			for (const record of page.records) {
				parts.push((first ? "" : ",") + JSON.stringify(record))
				first = false
			}

			if (page.next === null) {
				break
			}

			after = page.next
		}

		parts.push("]")
	}

	parts.push("}")
	return new Blob(parts, { type: "application/json" })
}

export const getWatchChecks = (userId: number) => backgroundScript.ask("activityChecks", userId)

export const refreshWatched = (userId: number): void => backgroundScript.send("activityRefresh", userId)

export const exportActivity = () => exportBackup(false)

export interface Backup {
	presence: unknown[]
	events: unknown[]
	lists: Partial<Record<keyof typeof LISTS, number[]>>
	settings: Record<string, unknown> | null
	/** Profile notes and other data kept only on this device, in a full backup. */
	local: LocalData | null
	exportedAt: string | null
	from: number | null
	to: number | null
	people: number
}

export const readBackup = async (file: File): Promise<Backup> => {
	let json: unknown

	try {
		json = JSON.parse(await file.text())
	} catch {
		throw new Error("That file isn't JSON")
	}

	const presence = isRecord(json) ? json["presence"] : null
	const events = isRecord(json) ? json["events"] : null

	if (!isRecord(json) || !Array.isArray(presence) || !Array.isArray(events)) {
		throw new Error("That file isn't a ReBTRoblox export")
	}

	const times: number[] = []
	const people = new Set<number>()

	for (const record of [...presence, ...events]) {
		const item = isRecord(record) ? record : {}
		const at = item["from"] ?? item["at"]
		const userId = item["userId"]
		if (typeof at === "number") {
			times.push(at)
		}
		if (typeof userId === "number" && Number.isSafeInteger(userId) && userId > 0) {
			people.add(userId)
		}
	}

	const lists: Backup["lists"] = {}
	const savedLists = isRecord(json["lists"]) ? json["lists"] : {}

	for (const key of Object.keys(LISTS) as Array<keyof typeof LISTS>) {
		const list = savedLists[key]
		if (Array.isArray(list)) {
			lists[key] = list.filter((id): id is number => Number.isSafeInteger(id))
		}
	}

	const settings = isRecord(json["settings"]) ? json["settings"] : null

	return {
		presence,
		events,
		lists,
		settings,
		local: readLocalData(json["local"]),
		exportedAt: str(json["exportedAt"]),
		from: times.length ? times.reduce((a, b) => Math.min(a, b)) : null,
		to: times.length ? times.reduce((a, b) => Math.max(a, b)) : null,
		people: people.size,
	}
}

const IMPORT_PAGE = 2000

/** Skips the watched and tracked lists, which are merged instead so none are lost. */
const restoreSettings = (settings: Record<string, unknown>) => {
	const lists = new Set<string>(Object.values(LISTS))
	let changed = 0
	let ignored = 0

	for (const [group, values] of Object.entries(settings)) {
		for (const [name, value] of Object.entries(isRecord(values) ? values : {})) {
			const path = `${group}.${name}`

			if (lists.has(path)) {
				continue
			}

			if (!SETTINGS.hasSetting(path)) {
				ignored++
				continue
			}

			try {
				if (SETTINGS.getDynamic(path) !== value) {
					SETTINGS.setDynamic(path, value)
					changed++
				}
			} catch {
				ignored++
			}
		}
	}

	return { changed, ignored }
}

/** Adds to what is recorded and to the lists. Nothing is replaced. */
export const importBackup = async (
	backup: Backup,
	onProgress: (share: number) => void,
	options: { settings?: boolean } = {},
) => {
	const importId = `${Date.now()}-${Math.random()}`
	const total = backup.presence.length + backup.events.length
	const result = {
		added: 0,
		skipped: 0,
		invalid: 0,
		settingsChanged: 0,
		settingsIgnored: 0,
		notesChanged: 0,
	}
	let sent = 0

	if (options.settings && backup.settings) {
		const restored = restoreSettings(backup.settings)
		result.settingsChanged = restored.changed
		result.settingsIgnored = restored.ignored
	}

	if (options.settings && backup.local) {
		result.notesChanged = await restoreLocal(backup.local)
	}

	for (const store of ["presence", "events"] as const) {
		const records = backup[store]

		for (let i = 0; i < records.length; i += IMPORT_PAGE) {
			const page = await backgroundScript.ask("activityImportPage", {
				importId,
				store,
				records: records.slice(i, i + IMPORT_PAGE),
			})

			if (!page) {
				throw new Error("The background stopped while importing")
			}

			result.added += page.added
			result.skipped += page.skipped
			result.invalid += page.invalid
			sent += Math.min(IMPORT_PAGE, records.length - i)
			onProgress(total ? sent / total : 1)
		}
	}

	for (const [key, path] of Object.entries(LISTS) as Array<
		[keyof typeof LISTS, (typeof LISTS)[keyof typeof LISTS]]
	>) {
		const incoming = backup.lists[key] ?? []
		const current = idsAt(path)
		const merged = [...new Set([...current, ...incoming])]

		if (merged.length !== current.length) {
			SETTINGS.set(path, merged)
		}
	}

	return result
}

export function getActivityEvents(userId: number): Promise<ActivityEvent[] | null>
export function getActivityEvents<K extends EventKind>(
	userId: number,
	kinds: readonly K[],
	since?: number,
): Promise<Array<EventOfKind<K>> | null>
export async function getActivityEvents(
	userId: number,
	kinds?: readonly EventKind[],
	since?: number,
): Promise<ActivityEvent[] | null> {
	const events = await backgroundScript.ask("activityEvents", {
		userId,
		kinds,
		...(since ? { since } : {}),
	})
	return (events && kinds ? ofKinds(events, kinds) : events) ?? null
}

// One decimal, dropped when it is zero, as in 250 MB and 12.4 MB.
const oneDecimal = (value: number) => String(Number(value.toFixed(1)))

export const formatBytes = (bytes: number): string =>
	bytes >= 1024 ** 3
		? `${oneDecimal(bytes / 1024 ** 3)} GB`
		: bytes >= 1024 ** 2
			? `${oneDecimal(bytes / 1024 ** 2)} MB`
			: `${Math.max(1, Math.round(bytes / 1024))} KB`

export const trackedUsageText = (usage: ActivityUsage): string => {
	const used = `Tracked counts use ${formatBytes(usage.sampleBytes)}`

	if (!usage.sampleLimitBytes) {
		return `${used}.`
	}

	return levelOf(usage.sampleBytes, usage.sampleLimitBytes) >= 2
		? `${used} of their ${formatBytes(usage.sampleLimitBytes)} limit. New counts aren't saved until you clear some or raise the limit.`
		: `${used} of their ${formatBytes(usage.sampleLimitBytes)} limit.`
}

export type ForceTarget = { kind: "user" | "game" | "group"; id: number } | { kind: "all" }

export interface ForceResult {
	ok: boolean
	/** How long until it may be asked again, when it was asked too soon. */
	wait?: number
	started?: boolean
	reason?: string
}

/** Runs checks now, within the background's limits on how often. */
export const forceCheck = (target: ForceTarget) => backgroundScript.ask("activityForceCheck", target)

export const getRecentEvents = (before?: number, beforeId?: number, limit = 30) =>
	backgroundScript.ask("activityRecent", { before, beforeId, limit })
