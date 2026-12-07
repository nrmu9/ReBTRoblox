// Roblox can send an event twice, and its list can lag it so the first direction is wrong.

export type RequestDirection = "received" | "sent"

export const requestStep = (
	before: RequestDirection | undefined,
	now: RequestDirection,
): "log" | "correct" | "skip" => (!before ? "log" : before !== now ? "correct" : "skip")

/** Whether the same push came within `window` ms of its first sighting, noting it if not. */
export const repeatedPush = (seen: Map<string, number>, key: string, now: number, window = 10e3): boolean => {
	for (const [other, at] of seen) {
		if (now - at >= window) {
			seen.delete(other)
		}
	}

	if (seen.has(key)) {
		return true
	}

	seen.set(key, now)
	return false
}

/** Received requests no longer in a list read in full were handled while no event was seen. */
export const pruneReceived = (
	pending: Readonly<Record<string, RequestDirection>>,
	incoming: readonly number[],
): Record<string, RequestDirection> => {
	const still = new Set(incoming.map(String))
	return Object.fromEntries(
		Object.entries(pending).filter(([id, direction]) => direction !== "received" || still.has(id)),
	)
}

/** The saved friend list with one live change made, so the next comparison doesn't log it again. */
export const withFriendChange = (list: readonly number[], otherId: number, added: boolean): number[] => {
	const ids = new Set(list.filter((id) => id > 0))

	if (added) {
		ids.add(otherId)
	} else {
		ids.delete(otherId)
	}

	return [...ids]
}

/** Drops entries older than `keepFor`, for maps that would otherwise grow as long as the background lives. */
export const pruneOlder = <K>(times: Map<K, number>, now: number, keepFor: number): void => {
	for (const [key, at] of times) {
		if (now - at >= keepFor) {
			times.delete(key)
		}
	}
}
