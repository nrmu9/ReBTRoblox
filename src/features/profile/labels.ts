import { SETTINGS } from "@/platform/settings"
import {
	labelsOf,
	parseLabelBook,
	serializeLabelBook,
	type FriendLabel,
	type LabelBook,
} from "@/features/profile/labelBook"

const PATH = "profile.friendLabelData"

let cached: { text: string; book: LabelBook } | null = null

export const readLabels = (): LabelBook => {
	const text = SETTINGS.get(PATH)

	if (cached?.text !== text) {
		cached = { text, book: parseLabelBook(text) }
	}

	return cached.book
}

export const writeLabels = (change: (book: LabelBook) => LabelBook): LabelBook => {
	const before = readLabels()
	const after = change(before)

	if (after !== before) {
		SETTINGS.set(PATH, serializeLabelBook(after))
	}

	return after
}

export const personLabels = (userId: number): FriendLabel[] => labelsOf(readLabels(), userId)

/** Also fires for changes made in other tabs. */
export const onLabelsChange = (fn: () => void): (() => void) => SETTINGS.onChange(PATH, fn)
