import { DAY, HOUR } from "@/util/time"
import type { ServerDetails } from "@/platform/messages"
import { joinInfoOf, locationOf, regionLabel } from "@/features/servers/format"

// No browser APIs, so the unit tests can use them.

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

/** CSS order for "Newest first" and "Oldest first". Servers not looked up go last. */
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

/** What the filters above the server list ask for. latest is the newest version known. */
export interface ServerFilter {
	region: string
	uptime: UptimeChoice
	version: VersionChoice
	latest: number
}

/** Whether only some servers pass. The uptime sorts only reorder. */
export const isFiltering = (filter: ServerFilter): boolean =>
	!!filter.region || !!UPTIME_RANGE[filter.uptime] || !!filter.version

/** A server not looked up has no region, so choosing one hides it. */
export const serverPasses = (
	details: ServerDetails | null | undefined,
	filter: ServerFilter,
	now: number,
): boolean => {
	const info = joinInfoOf(details)

	return (
		(!filter.region || regionLabel(locationOf(details)) === filter.region) &&
		uptimePasses(info?.startedAt, now, filter.uptime) &&
		versionPasses(info?.placeVersion, filter.version, filter.latest)
	)
}

/** Whether the answer says what the filters ask for. Roblox leaves the start time out for many servers. */
export const canJudge = (details: ServerDetails | null | undefined, filter: ServerFilter): boolean => {
	if (!details || details.kind === "refused") {
		return false
	}

	const info = joinInfoOf(details)

	return (
		(!UPTIME_RANGE[filter.uptime] || !!info?.startedAt) &&
		(!filter.version || !!info?.placeVersion) &&
		(!filter.region || !!locationOf(details))
	)
}

/** Roblox gave no reason, unlike a full or closed server. */
export const isUnanswered = (details: ServerDetails | null | undefined): boolean =>
	!details || (details.kind === "refused" && details.status === null)

export const SCAN_STATES = ["looking", "paused", "done", "stopped", "failed"] as const
export type ScanState = (typeof SCAN_STATES)[number]

/** How far the filters have read through the servers. */
export interface ScanStatus {
	state: ScanState
	checked: number
	matches: number
	/** Full servers, lookups Roblox didn't answer and answers without what the filters ask for. */
	unknown: number
}

const count = (value: number) => value.toLocaleString("en-US")

export const scanText = ({ state, checked, matches, unknown }: ScanStatus): string => {
	const servers = `${count(checked)} ${checked === 1 ? "server" : "servers"}`
	const found = `${count(matches)} ${matches === 1 ? "match" : "matches"}`
	const skipped = unknown ? `. ${count(unknown)} couldn't be checked` : ""

	switch (state) {
		case "done":
			return `Checked all ${servers}, ${found}${skipped}`
		case "stopped":
			return `Stopped after ${servers}, ${found}${skipped}`
		case "failed":
			return `Roblox stopped answering after ${servers}, ${found}${skipped}`
		default:
			return `Checked ${servers}, ${found}${skipped}`
	}
}
