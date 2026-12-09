import { isRecord } from "@/api/check"
import { normalizeNote, type NoteBook } from "@/features/profile/noteBook"

// Device-only data that a full backup carries besides settings and activity.

/** btrLocalStorage values that hold choices, not caches that refill themselves. Backups name them localStorage. */
export const LOCAL_KEYS = ["svSettings", "dislikedPlaces", "hiddenNames"] as const

export type LocalKey = (typeof LOCAL_KEYS)[number]

export interface LocalData {
	profileNotes: NoteBook
	localStorage: Partial<Record<LocalKey, unknown>>
}

/** A backup's note replaces a different one only if newer, so an old file never undoes a later edit. */
export const mergeNotes = (current: NoteBook, incoming: unknown): { book: NoteBook; changed: number } => {
	const book: NoteBook = { ...current }
	let changed = 0

	for (const [userId, entry] of Object.entries(isRecord(incoming) ? incoming : {})) {
		if (!/^[1-9]\d{0,15}$/.test(userId) || !isRecord(entry)) {
			continue
		}

		const text = normalizeNote(entry["text"])
		const at = Number(entry["at"])
		const mineText = normalizeNote(book[userId]?.text)
		const mineAt = Number(book[userId]?.at)

		if (text && mineText !== text && (!mineText || !Number.isFinite(mineAt) || at > mineAt)) {
			book[userId] = { text, at: Number.isFinite(at) ? at : 0 }
			changed++
		}
	}

	return { book, changed }
}

/** Lists are joined. Single choices take the backup's value. */
export const mergeLocal = (key: LocalKey, current: unknown, incoming: unknown): unknown => {
	if (key === "dislikedPlaces") {
		const list = (value: unknown) =>
			Array.isArray(value) ? value.filter((id) => typeof id === "string") : []
		return [...new Set([...list(current), ...list(incoming)])]
	}

	if (key === "hiddenNames") {
		return { ...(isRecord(incoming) ? incoming : {}), ...(isRecord(current) ? current : {}) }
	}

	return incoming
}

const readNoteBook = (value: unknown): NoteBook =>
	Object.fromEntries(
		Object.entries(isRecord(value) ? value : {}).filter(
			(pair): pair is [string, Record<string, unknown>] => isRecord(pair[1]),
		),
	)

export const readLocalData = (json: unknown): LocalData | null => {
	if (!isRecord(json)) {
		return null
	}

	const stored = isRecord(json["localStorage"]) ? json["localStorage"] : {}

	return {
		profileNotes: readNoteBook(json["profileNotes"]),
		localStorage: Object.fromEntries(
			LOCAL_KEYS.filter((key) => stored[key] !== undefined && stored[key] !== null).map((key) => [
				key,
				stored[key],
			]),
		),
	}
}
