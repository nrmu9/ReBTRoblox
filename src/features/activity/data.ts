import { backgroundScript } from "@/platform/messaging"
import type { ActivityUsage } from "@/features/activity/store"
import type { ActivityEvent, EventKind, EventOfKind } from "@/features/activity/events"
import { levelOf } from "@/features/activity/budget"
import type { UserId } from "@/api/ids"

// Page side of the activity database, which only the background opens.

// Here rather than beside the event types so main.js doesn't hold the event readers.
const ofKinds = <K extends EventKind>(events: readonly ActivityEvent[], kinds: readonly K[]) =>
	events.filter((event): event is EventOfKind<K> => kinds.some((kind) => kind === event.kind))

export const getActivityUsage = () => backgroundScript.ask("activityUsage")

/** Null clears all of it. Resolves false if it stopped early. */
export const clearActivityBefore = (
	before: number | null,
	onProgress: (cleared: number, total: number) => void,
): Promise<boolean> =>
	new Promise((resolve) => {
		backgroundScript.send("activityClear", before, (answer) => {
			if (answer && !answer.done) {
				onProgress(answer.cleared, answer.total)
			} else {
				resolve(!!answer)
			}
		})
	})

export const getSamples = (userId: number, since?: number) =>
	backgroundScript.ask("activitySamples", { userId, ...(since ? { since } : {}) })

export const getWatchChecks = (userId: UserId) => backgroundScript.ask("activityChecks", userId)

export const refreshWatched = (userId: UserId): void => backgroundScript.send("activityRefresh", userId)

export function getActivityEvents(userId: number): Promise<ActivityEvent[] | null>
export function getActivityEvents<K extends EventKind>(
	userId: number,
	kinds: readonly K[],
	since?: number,
): Promise<Array<EventOfKind<K>> | null>
export async function getActivityEvents(
	userId: number,
	kinds?: readonly EventKind[],
	since?: number,
): Promise<ActivityEvent[] | null> {
	const events = await backgroundScript.ask("activityEvents", {
		userId,
		kinds,
		...(since ? { since } : {}),
	})
	return (events && kinds ? ofKinds(events, kinds) : events) ?? null
}

// One decimal, dropped when it is zero, as in 250 MB and 12.4 MB.
const oneDecimal = (value: number) => String(Number(value.toFixed(1)))

export const formatBytes = (bytes: number): string =>
	bytes >= 1024 ** 3
		? `${oneDecimal(bytes / 1024 ** 3)} GB`
		: bytes >= 1024 ** 2
			? `${oneDecimal(bytes / 1024 ** 2)} MB`
			: `${Math.max(1, Math.round(bytes / 1024))} KB`

export const trackedUsageText = (usage: ActivityUsage): string => {
	const used = `Tracked counts use ${formatBytes(usage.sampleBytes)}`

	if (!usage.sampleLimitBytes) {
		return `${used}.`
	}

	return levelOf(usage.sampleBytes, usage.sampleLimitBytes) >= 2
		? `${used} of their ${formatBytes(usage.sampleLimitBytes)} limit. New counts aren't saved until you clear some or raise the limit.`
		: `${used} of their ${formatBytes(usage.sampleLimitBytes)} limit.`
}

export type ForceTarget =
	{ kind: "user"; id: UserId } | { kind: "game" | "group"; id: number } | { kind: "all" }

export interface ForceResult {
	ok: boolean
	/** How long until it may be asked again, when it was asked too soon. */
	wait?: number
	started?: boolean
	reason?: string
}

/** Runs checks now, within the background's limits on how often. */
export const forceCheck = (target: ForceTarget) => backgroundScript.ask("activityForceCheck", target)

export const getRecentEvents = (before?: number, beforeId?: number, limit = 30) =>
	backgroundScript.ask("activityRecent", { before, beforeId, limit })
