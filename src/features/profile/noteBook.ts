export const MAX_NOTE_LENGTH = 500

export type NoteBook = Record<string, { text?: unknown; at?: unknown } | undefined>

/** Plain text with ordinary line breaks, trimmed and capped. */
export const normalizeNote = (value: unknown): string =>
	typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, MAX_NOTE_LENGTH) : ""
