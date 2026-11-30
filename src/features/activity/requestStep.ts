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
