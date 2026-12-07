import { storage } from "@/platform/extensionStorage"
import { normalizeNote, type NoteBook } from "@/features/profile/noteBook"

export const NOTES_FIELD = "profileNotes"

const isUserId = (key: string) => /^[1-9]\d{0,15}$/.test(key)

export const readNotes = async (): Promise<NoteBook> => {
	const book: unknown = (await storage.get("profileNotes")).profileNotes
	return book && typeof book === "object" && !Array.isArray(book) ? (book as NoteBook) : {}
}

/** The notes in a backup file that can be read, by user id. */
export const notesIn = (value: unknown): Record<string, { text: string; at: number }> => {
	const notes: Record<string, { text: string; at: number }> = {}

	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return notes
	}

	for (const [id, entry] of Object.entries(value)) {
		const text = normalizeNote((entry as { text?: unknown } | null)?.text)
		const at = Number((entry as { at?: unknown } | null)?.at)

		if (isUserId(id) && text) {
			notes[id] = { text, at: Number.isFinite(at) ? at : 0 }
		}
	}

	return notes
}

/** The newer of each pair wins, so restoring an old file never undoes a later edit. */
export const mergeNotes = (current: NoteBook, incoming: unknown): { book: NoteBook; changed: number } => {
	const book = { ...current }
	let changed = 0

	for (const [id, note] of Object.entries(notesIn(incoming))) {
		const mine = book[id]
		const mineAt = Number(mine?.at)

		if (normalizeNote(mine?.text) === note.text) {
			continue
		}

		if (!mine || !normalizeNote(mine.text) || !Number.isFinite(mineAt) || note.at > mineAt) {
			book[id] = note
			changed++
		}
	}

	return { book, changed }
}

export const restoreNotes = async (incoming: unknown): Promise<number> => {
	const { book, changed } = mergeNotes(await readNotes(), incoming)

	if (changed) {
		await storage.set("profileNotes", book)
	}

	return changed
}
