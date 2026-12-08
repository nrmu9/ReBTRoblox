/** "extend" only moved the end of current presence later. A page can show that without rereading. */
export type ChangeKind = "extend" | "presence" | "events" | "all"

export interface ActivityChange {
	/** Users who changed, or null for everyone. */
	users: number[] | null
	at: number
	presence?: number[]
	extended?: number[]
	events?: number[]
}

export interface UserChange {
	presence: "none" | "extend" | "full"
	events: boolean
}

export type Pending = Map<number, UserChange>

/** The bigger change wins. */
export const addChange = (pending: Pending, userIds: Iterable<number>, kind: ChangeKind): void => {
	for (const userId of userIds) {
		const entry = pending.get(userId) ?? { presence: "none", events: false }

		if (kind === "events" || kind === "all") {
			entry.events = true
		}

		if (kind === "presence" || kind === "all") {
			entry.presence = "full"
		} else if (kind === "extend" && entry.presence === "none") {
			entry.presence = "extend"
		}

		pending.set(userId, entry)
	}
}

export const changeOf = (pending: Pending | null, at: number): ActivityChange => {
	if (!pending) {
		return { users: null, at }
	}

	const ids = (test: (change: UserChange) => boolean) =>
		[...pending].filter(([, change]) => test(change)).map(([userId]) => userId)

	return {
		users: [...pending.keys()],
		at,
		presence: ids((change) => change.presence === "full"),
		extended: ids((change) => change.presence === "extend"),
		events: ids((change) => change.events),
	}
}

/** Null if nothing changed for this person. */
export const changeFor = (change: ActivityChange, userId: number): UserChange | null => {
	if (change.users === null) {
		return { presence: "full", events: true }
	}

	if (!change.users.includes(userId)) {
		return null
	}

	// Written by a version that didn't say what changed.
	if (!change.presence && !change.extended && !change.events) {
		return { presence: "full", events: true }
	}

	return {
		presence: change.presence?.includes(userId)
			? "full"
			: change.extended?.includes(userId)
				? "extend"
				: "none",
		events: !!change.events?.includes(userId),
	}
}
