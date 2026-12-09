import { must } from "@/util"
import { isOneOf, isRecord } from "@/platform/pageInput"
import { MINUTE } from "@/util/time"
import { Presence } from "@/api/enums"

export type CheckKind = "friends" | "profile" | "badges" | "favorites" | "follows"

export const CHECK_KINDS: CheckKind[] = ["friends", "profile", "badges", "favorites", "follows"]

/** When each of someone's checks last ran. */
export type UserChecks = Partial<Record<CheckKind, number>>

export type WatchChecks = Record<number, UserChecks>

/** When checks last got an answer, and when a newer try failed. Presence covers everyone at once. */
export type CheckTimes = UserChecks & { presence?: number; failedAt?: number }

/** A try that failed doesn't count as checked, but is told apart from never trying. */
export const checkTimes = (tried: UserChecks, answered: UserChecks): CheckTimes => {
	const times: CheckTimes = { ...answered }

	for (const kind of CHECK_KINDS) {
		const at = tried[kind]

		if (at && at > (answered[kind] ?? 0)) {
			times.failedAt = Math.max(times.failedAt ?? 0, at)
		}
	}

	return times
}

export const lastAnswer = (times: CheckTimes | null | undefined): number | null => {
	const all = [...CHECK_KINDS.map((kind) => times?.[kind]), times?.presence]
	const known = all.filter((at): at is number => typeof at === "number" && at > 0)
	return known.length ? Math.max(...known) : null
}

export const SPEEDS = [
	{ key: "slowest", label: "Slowest", factor: 4 },
	{ key: "slow", label: "Slow", factor: 2 },
	{ key: "normal", label: "Normal", factor: 1 },
	{ key: "fast", label: "Fast", factor: 1 / 2 },
	{ key: "faster", label: "Faster", factor: 1 / 4 },
	{ key: "fastest", label: "Fastest", factor: 1 / 8 },
] as const

export type SpeedKey = (typeof SPEEDS)[number]["key"]

export const SPEED_KEYS: SpeedKey[] = SPEEDS.map((speed) => speed.key)

export const DEFAULT_SPEED: SpeedKey = "normal"

export const speedOf = (key: string | undefined): (typeof SPEEDS)[number] =>
	SPEEDS.find((speed) => speed.key === key) ??
	must(
		SPEEDS.find((speed) => speed.key === DEFAULT_SPEED),
		"default speed",
	)

export type Watchable = "user" | "game" | "group"

/** Speeds set for one person, game or community, by `${kind}:${id}`. */
export type SpeedOverrides = Record<string, SpeedKey>

/** Null unless it is a record. Entries with an unknown speed are dropped. */
export const readOverrides = (data: unknown): Readonly<SpeedOverrides> | null =>
	isRecord(data)
		? Object.fromEntries(
				Object.entries(data).filter((entry): entry is [string, SpeedKey] =>
					isOneOf(entry[1], SPEED_KEYS),
				),
			)
		: null

export const overrideKey = (kind: Watchable, id: number) => `${kind}:${id}`

export const factorFor = (
	kind: Watchable,
	id: number,
	globalSpeed: string,
	overrides: Readonly<SpeedOverrides>,
): number => speedOf(overrides[overrideKey(kind, id)] ?? globalSpeed).factor

/** Intervals at Normal by Roblox's presence type: 0 offline, 1 online, 2 in game. Online people change more. */
export const intervalsFor = (presence: number | null | undefined, factor = 1): Record<CheckKind, number> => {
	const online = !!presence
	const playing = presence === Presence.InGame

	return {
		friends: (online ? 10 : 30) * MINUTE * factor,
		profile: 2 * 60 * MINUTE * factor,
		badges: (playing ? 5 : online ? 15 : 30) * MINUTE * factor,
		favorites: (online ? 60 : 120) * MINUTE * factor,
		follows: (online ? 30 : 60) * MINUTE * factor,
	}
}

export const TRACKED_INTERVALS = {
	game: 5 * MINUTE,
	group: 20 * MINUTE,
	groupGames: 2 * 60 * MINUTE,
}

/** Never under a minute, as checks run on the minute's tick. */
export const everyText = (ms: number): string => {
	const minutes = Math.max(1, Math.round(ms / MINUTE))

	if (minutes === 1) {
		return "every minute"
	}

	if (minutes < 90) {
		return `every ${minutes} minutes`
	}

	const hours = Math.round((minutes / 60) * 2) / 2
	return hours === 1 ? "every hour" : `every ${hours} hours`
}

// These cover everyone at once, so they follow only the global speed, within limits.
export const PRESENCE_EVERY = 2 * MINUTE
export const QUICK_EVERY = 5 * MINUTE
export const sharedInterval = (base: number, globalFactor: number) =>
	Math.min(base * 2, Math.max(MINUTE, base * globalFactor))

/** Overdue by how many of their intervals have passed. */
export const mostOverdue = <K extends number>(
	userIds: readonly K[],
	due: WatchChecks,
	presenceOf: (userId: K) => number | null | undefined,
	factorOf: (userId: K) => number,
	now: number,
	limit: number,
): Array<{ userId: K; kind: CheckKind }> => {
	const overdue: Array<{ userId: K; kind: CheckKind; by: number }> = []

	for (const userId of userIds) {
		const intervals = intervalsFor(presenceOf(userId), factorOf(userId))

		for (const kind of CHECK_KINDS) {
			const by = (now - (due[userId]?.[kind] ?? 0)) / intervals[kind]

			if (by >= 1) {
				overdue.push({ userId, kind, by })
			}
		}
	}

	return overdue
		.toSorted((a, b) => b.by - a.by)
		.slice(0, limit)
		.map(({ userId, kind }) => ({ userId, kind }))
}

// Rough requests each check makes, for the estimate only.
const REQUESTS: Record<CheckKind, number> = {
	friends: 2,
	profile: 3,
	badges: 1.5,
	favorites: 15,
	follows: 6,
}
const GAME_REQUESTS = 2
const GROUP_REQUESTS = 2
const GROUP_GAMES_REQUESTS = 1
// Users, avatars and presence go a hundred at a time.
const PER_BATCH = 100
const GAMES_PER_BATCH = 50

export const MIN_CHECKS_PER_TICK = 3
export const MAX_CHECKS_PER_TICK = 20

/** How many checks a minute's tick may run, so faster speeds aren't held back by a fixed cap. */
export const checksPerTick = (checksPerMinute: number) =>
	Math.min(MAX_CHECKS_PER_TICK, Math.max(MIN_CHECKS_PER_TICK, Math.ceil(checksPerMinute * 1.25)))

export interface LoadInput {
	userFactors: number[]
	gameFactors: number[]
	groupFactors: number[]
	globalFactor: number
}

export interface Load {
	requestsPerMinute: number
	checksPerMinute: number
	/** Over what one tick can run, so checks fall behind what was set. */
	behind: boolean
	level: 0 | 1 | 2 | 3
}

// Requests a minute where each level starts.
export const LOAD_LEVELS = [0, 12, 30, 60] as const

/** Assumes everyone is online but not playing, a middle case. */
export const estimateLoad = ({ userFactors, gameFactors, groupFactors, globalFactor }: LoadInput): Load => {
	let requests = 0
	let checks = 0

	for (const factor of userFactors) {
		const intervals = intervalsFor(1, factor)

		for (const kind of CHECK_KINDS) {
			const perMinute = MINUTE / intervals[kind]
			checks += perMinute
			requests += perMinute * REQUESTS[kind]
		}
	}

	if (userFactors.length) {
		const batches = Math.ceil(userFactors.length / PER_BATCH)
		requests += (batches * MINUTE) / sharedInterval(PRESENCE_EVERY, globalFactor)
		requests += (2 * batches * MINUTE) / sharedInterval(QUICK_EVERY, globalFactor)
	}

	// Games due together share their requests.
	for (const factor of new Set(gameFactors)) {
		const batches = Math.ceil(gameFactors.filter((other) => other === factor).length / GAMES_PER_BATCH)
		requests += (batches * GAME_REQUESTS * MINUTE) / (TRACKED_INTERVALS.game * factor)
	}

	for (const factor of groupFactors) {
		requests += (GROUP_REQUESTS * MINUTE) / (TRACKED_INTERVALS.group * factor)
		requests += (GROUP_GAMES_REQUESTS * MINUTE) / (TRACKED_INTERVALS.groupGames * factor)
	}

	const level: Load["level"] =
		requests >= LOAD_LEVELS[3] ? 3 : requests >= LOAD_LEVELS[2] ? 2 : requests >= LOAD_LEVELS[1] ? 1 : 0

	return {
		requestsPerMinute: requests,
		checksPerMinute: checks,
		behind: checks * 1.25 > MAX_CHECKS_PER_TICK,
		level,
	}
}
