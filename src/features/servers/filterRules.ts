// No browser APIs, so the unit tests can use them.

const HOUR = 60 * 60e3
const DAY = 24 * HOUR

export type UptimeChoice = "" | "newest" | "oldest" | "under1h" | "under6h" | "over6h" | "over1d"

export const UPTIME_CHOICES: ReadonlyArray<readonly [UptimeChoice, string]> = [
	["", "Any"],
	["newest", "Newest first"],
	["oldest", "Oldest first"],
	["under1h", "Under 1 hour"],
	["under6h", "Under 6 hours"],
	["over6h", "Over 6 hours"],
	["over1d", "Over a day"],
]

const UPTIME_RANGE: Partial<Record<UptimeChoice, [min: number, max: number]>> = {
	under1h: [0, HOUR],
	under6h: [0, 6 * HOUR],
	over6h: [6 * HOUR, Infinity],
	over1d: [DAY, Infinity],
}

export const isUptimeChoice = (value: string): value is UptimeChoice =>
	UPTIME_CHOICES.some(([choice]) => choice === value)

/** Once a range is picked, a server whose start isn't known can't be shown to match it. */
export const uptimePasses = (startedAt: number | null | undefined, now: number, choice: UptimeChoice) => {
	const range = UPTIME_RANGE[choice]

	if (!range) {
		return true
	}

	if (!startedAt) {
		return false
	}

	const uptime = now - startedAt
	return uptime >= range[0] && uptime < range[1]
}

/** "" any, "latest", or a version number. */
export type VersionChoice = string

export const versionPasses = (
	version: number | null | undefined,
	choice: VersionChoice,
	latest: number,
): boolean => {
	if (!choice) {
		return true
	}

	if (!version) {
		return false
	}

	return version === (choice === "latest" ? latest : Number(choice))
}

/** Css order for "Newest first" and "Oldest first"; servers not looked up go last. */
export const uptimeOrder = (startedAts: ReadonlyArray<number | null>, choice: UptimeChoice): number[] => {
	if (choice !== "newest" && choice !== "oldest") {
		return startedAts.map(() => 0)
	}

	const ranked = startedAts
		.map((startedAt, index) => ({ startedAt, index }))
		.filter((entry): entry is { startedAt: number; index: number } => !!entry.startedAt)
		.toSorted((a, b) => (choice === "newest" ? b.startedAt - a.startedAt : a.startedAt - b.startedAt))

	const order = startedAts.map(() => ranked.length + 1)
	ranked.forEach((entry, rank) => (order[entry.index] = rank + 1))
	return order
}
