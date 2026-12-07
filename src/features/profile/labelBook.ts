// Friend labels, kept as one setting so Sync Settings and backups carry them.

import { decodeJson, encodeJson, type JsonCodec } from "@/platform/settings/json"

export const LABEL_COLORS = [
	"gray",
	"red",
	"orange",
	"yellow",
	"green",
	"teal",
	"blue",
	"purple",
	"pink",
] as const

export type LabelColor = (typeof LABEL_COLORS)[number]

export const COLOR_NAMES: Record<LabelColor, string> = {
	gray: "Gray",
	red: "Red",
	orange: "Orange",
	yellow: "Yellow",
	green: "Green",
	teal: "Teal",
	blue: "Blue",
	purple: "Purple",
	pink: "Pink",
}

export const MAX_LABELS = 20
export const MAX_LABEL_NAME = 24
/** Sync holds about 90 KB for every setting together. */
export const MAX_LABELLED = 1000

export interface FriendLabel {
	readonly id: number
	readonly name: string
	readonly color: LabelColor
}

export interface LabelBook {
	/** In the order they were made. */
	readonly labels: readonly FriendLabel[]
	/** Label ids by user id; nobody is kept without one. */
	readonly people: ReadonlyMap<number, readonly number[]>
}

export const EMPTY_BOOK: LabelBook = { labels: [], people: new Map() }

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const isColor = (value: unknown): value is LabelColor =>
	typeof value === "string" && (LABEL_COLORS as readonly string[]).includes(value)

/** One line, trimmed and capped. */
export const normalizeLabelName = (value: unknown): string =>
	typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_NAME).trim() : ""

const readLabel = (entry: unknown): FriendLabel | null => {
	if (!Array.isArray(entry)) {
		return null
	}

	const [id, name, color] = entry as unknown[]
	const text = normalizeLabelName(name)

	// A colour this version doesn't know still keeps the label.
	return isId(id) && text ? { id, name: text, color: isColor(color) ? color : "gray" } : null
}

/** Whatever was stored, as far as it makes sense. */
const readLabelBook = (data: unknown): LabelBook | null => {
	if (!data || typeof data !== "object" || Array.isArray(data)) {
		return null
	}

	const { l: rawLabels, u: rawPeople } = data as { l?: unknown; u?: unknown }
	const labels: FriendLabel[] = []

	for (const entry of Array.isArray(rawLabels) ? rawLabels : []) {
		const label = readLabel(entry)

		if (label && labels.length < MAX_LABELS && !labels.some((other) => other.id === label.id)) {
			labels.push(label)
		}
	}

	const known = new Set(labels.map((label) => label.id))
	const people = new Map<number, number[]>()

	if (rawPeople && typeof rawPeople === "object" && !Array.isArray(rawPeople)) {
		for (const [key, ids] of Object.entries(rawPeople)) {
			const userId = Number(key)
			const kept = Array.isArray(ids) ? [...new Set(ids.filter((id) => known.has(id)))] : []

			if (String(userId) === key && isId(userId) && kept.length && people.size < MAX_LABELLED) {
				people.set(userId, kept)
			}
		}
	}

	return { labels, people }
}

/** Null for a book with no labels, as the empty book writes, so the setting stays at its default. */
const writeLabelBook = (book: LabelBook): unknown => {
	if (!book.labels.length) {
		return null
	}

	const people: Record<string, readonly number[]> = {}
	book.people.forEach((ids, userId) => (people[userId] = ids))

	return {
		l: book.labels.map((label) => [label.id, label.name, label.color]),
		u: people,
	}
}

/** How profile.friendLabelData is stored. */
export const LABEL_BOOK: JsonCodec<LabelBook> = {
	default: EMPTY_BOOK,
	read: readLabelBook,
	write: writeLabelBook,
}

export const parseLabelBook = (text: string | undefined): LabelBook => decodeJson(LABEL_BOOK, text)

export const serializeLabelBook = (book: LabelBook): string => encodeJson(LABEL_BOOK, book)

const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0

/** Why a name can't be used, or null when it can. */
export const labelNameProblem = (book: LabelBook, name: string, except?: number): string | null => {
	const text = normalizeLabelName(name)

	if (!text) {
		return "Give the label a name"
	}

	return book.labels.some((label) => label.id !== except && sameName(label.name, text))
		? "You already have a label with that name"
		: null
}

/** The new book and the label's id, or null when the name is taken or there are too many. */
export const addLabel = (
	book: LabelBook,
	name: string,
	color: LabelColor,
): { book: LabelBook; id: number } | null => {
	if (book.labels.length >= MAX_LABELS || labelNameProblem(book, name)) {
		return null
	}

	const id = Math.max(0, ...book.labels.map((label) => label.id)) + 1
	const label: FriendLabel = { id, name: normalizeLabelName(name), color: isColor(color) ? color : "gray" }

	return { book: { labels: book.labels.concat(label), people: book.people }, id }
}

/** Renames and recolours; a taken or empty name leaves the name as it was. */
export const editLabel = (
	book: LabelBook,
	id: number,
	changes: { name?: string; color?: LabelColor },
): LabelBook => ({
	labels: book.labels.map((label) => {
		if (label.id !== id) {
			return label
		}

		const name =
			changes.name !== undefined && !labelNameProblem(book, changes.name, id)
				? normalizeLabelName(changes.name)
				: label.name

		return { id, name, color: isColor(changes.color) ? changes.color : label.color }
	}),
	people: book.people,
})

/** Takes the label off everyone too. */
export const deleteLabel = (book: LabelBook, id: number): LabelBook => {
	const people = new Map<number, readonly number[]>()

	book.people.forEach((ids, userId) => {
		const kept = ids.filter((labelId) => labelId !== id)

		if (kept.length) {
			people.set(userId, kept)
		}
	})

	return { labels: book.labels.filter((label) => label.id !== id), people }
}

/** Unchanged when the label doesn't exist, or the person would be one too many. */
export const setPersonLabel = (book: LabelBook, userId: number, labelId: number, on: boolean): LabelBook => {
	const current = book.people.get(userId) ?? []

	if (
		!isId(userId) ||
		!book.labels.some((label) => label.id === labelId) ||
		current.includes(labelId) === on
	) {
		return book
	}

	if (on && !current.length && book.people.size >= MAX_LABELLED) {
		return book
	}

	const people = new Map(book.people)
	const next = on ? [...current, labelId] : current.filter((id) => id !== labelId)

	if (next.length) {
		people.set(userId, next)
	} else {
		people.delete(userId)
	}

	return { labels: book.labels, people }
}

/** Someone's labels, in the order the labels were made. */
export const labelsOf = (book: LabelBook, userId: number): FriendLabel[] => {
	const ids = book.people.get(userId)
	return ids ? book.labels.filter((label) => ids.includes(label.id)) : []
}

/** How many people have each label. */
export const labelCounts = (book: LabelBook): Map<number, number> => {
	const counts = new Map(book.labels.map((label) => [label.id, 0]))
	book.people.forEach((ids) => ids.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1)))
	return counts
}

export const isFull = (book: LabelBook, userId: number): boolean =>
	!book.people.has(userId) && book.people.size >= MAX_LABELLED
