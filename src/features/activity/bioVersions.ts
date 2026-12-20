export interface BioVersion {
	text: string
	at: number
	/** Shown before the date. */
	label: "Until" | "Changed" | "Cleared" | "Seen"
}

interface BioChange {
	before: string
	after: string
	at: number
}

/** Newest first. Logged changes come from watching them, the saved copy from any visit. */
export const bioVersions = (
	logged: readonly BioChange[],
	saved: { text: string; at: number } | undefined,
): BioVersion[] => {
	const changes = logged.toSorted((a, b) => a.at - b.at)
	const first = changes[0]
	const versions: BioVersion[] = first ? [{ text: first.before, at: first.at, label: "Until" }] : []

	for (const change of changes) {
		versions.push({ text: change.after, at: change.at, label: change.after ? "Changed" : "Cleared" })
	}

	if (saved && !versions.some((version) => version.text === saved.text)) {
		versions.push({ text: saved.text, at: saved.at, label: "Seen" })
	}

	// Entries at the same time keep the order they happened in.
	return versions
		.toSorted((a, b) => a.at - b.at)
		.toReversed()
		.filter((version, index, list) => version.text !== list[index - 1]?.text)
}

/** Null for `current` means it couldn't be read. */
export const hasOtherBio = (versions: readonly BioVersion[], current: string | null): boolean =>
	versions.some((version) => version.text && version.text !== current)
