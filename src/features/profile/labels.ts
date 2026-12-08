import { SETTINGS } from "@/platform/settings"
import { labelsOf, type FriendLabel, type LabelBook } from "@/features/profile/labelBook"
import type { UserId } from "@/api/ids"

const PATH = "profile.friendLabelData"

export const readLabels = (): LabelBook => SETTINGS.get(PATH)

export const writeLabels = (change: (book: LabelBook) => LabelBook): LabelBook => {
	const before = readLabels()
	const after = change(before)

	if (after !== before) {
		SETTINGS.set(PATH, after)
	}

	return after
}

export const personLabels = (userId: UserId): FriendLabel[] => labelsOf(readLabels(), userId)

/** Also fires for changes made in other tabs. */
export const onLabelsChange = (fn: () => void): (() => void) => SETTINGS.onChange(PATH, fn)
