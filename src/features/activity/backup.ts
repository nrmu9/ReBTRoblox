import { isRecord, str } from "@/api/check"
import { idsAt, setIds } from "@/features/activity/lists"
import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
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

// Apart from data.ts so backups load with the settings panel rather than in main.js.

const LIST_KEYS = ["watchedUsers", "trackedGames", "trackedGroups"] as const

const LISTS = {
	watchedUsers: "profile.watchedUsers",
	trackedGames: "profile.trackedGames",
	trackedGroups: "profile.trackedGroups",
} as const satisfies Record<(typeof LIST_KEYS)[number], string>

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

	const kept = await backgroundScript.ask("activityKeptExport")

	if (!kept) {
		throw new Error("Activity data could not be read")
	}

	parts.push(`,"kept":${JSON.stringify(kept)}}`)
	return new Blob(parts, { type: "application/json" })
}

export const exportActivity = () => exportBackup(false)

export interface Backup {
	presence: unknown[]
	events: unknown[]
	/** Saved bios, past usernames and friend lists by user id. Older backups have none. */
	kept: Record<string, unknown>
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

	for (const key of LIST_KEYS) {
		const list = savedLists[key]
		if (Array.isArray(list)) {
			lists[key] = list.filter((id): id is number => Number.isSafeInteger(id))
		}
	}

	const settings = isRecord(json["settings"]) ? json["settings"] : null

	return {
		presence,
		events,
		kept: isRecord(json["kept"]) ? json["kept"] : {},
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
		keptChanged: 0,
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

	const kept = Object.entries(backup.kept)

	for (let i = 0; i < kept.length; i += IMPORT_PAGE) {
		const changed = await backgroundScript.ask(
			"activityKeptImport",
			Object.fromEntries(kept.slice(i, i + IMPORT_PAGE)),
		)

		if (changed === null || changed === undefined) {
			throw new Error("The background stopped while importing")
		}

		result.keptChanged += changed
	}

	for (const key of LIST_KEYS) {
		const path = LISTS[key]
		const incoming = backup.lists[key] ?? []
		const current = idsAt(path)
		const merged = [...new Set([...current, ...incoming])]

		if (merged.length !== current.length) {
			setIds(path, merged)
		}
	}

	return result
}
