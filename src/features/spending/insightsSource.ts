import { api, orNull } from "@/api"
import type { ScanStatus, SpendRecord } from "@/features/spending/data"
import {
	balanceHistory,
	balanceInRange,
	insightsOf,
	type BalancePoint,
	type Insights,
	type InsightsRange,
} from "@/features/spending/history"
import { withGroupNames } from "@/features/spending/groupNames"
import { getPendingState, getRecords, getScanState, type ScanKind } from "@/features/spending/store"

// Background only: the Insights tab's numbers, worked out here so the page stays quick.

export interface InsightsNotes {
	/** The first read of the history isn't done. */
	scanning: boolean
	/** Purchases, or sales and payouts, aren't read as their settings are off. */
	spendingOff: boolean
	earningsOff: boolean
	/** Roblox stopped paging some kind of history here, so the balance line starts at it. */
	cutoff: number | null
	/** Robux still pending from sales, left out of the balance line until released. */
	pending: number
}

export interface InsightsAnswer extends Insights {
	/** The range asked for, which range resolves. */
	picked: InsightsRange
	/** Null when the balance couldn't be read. */
	balance: { line: BalancePoint[]; robux: number; opening: number } | null
	notes: InsightsNotes
}

export interface ScanScope {
	spending: boolean
	earnings: boolean
	kinds: readonly ScanKind[]
	status: ScanStatus
}

const BALANCE_FRESH = 30e3

let known: { userId: number; robux: number; at: number } | null = null

const balanceOf = async (userId: number): Promise<number | null> => {
	if (known?.userId === userId && Date.now() - known.at < BALANCE_FRESH) {
		return known.robux
	}

	const answer = await orNull(api.economy.currency({ userId }))

	if (answer) {
		known = { userId, robux: answer.robux, at: Date.now() }
	}

	return answer?.robux ?? null
}

interface DevHistory {
	records: SpendRecord[]
	balance: number
}

// Dev builds only: a made up history set from the service worker's console, for screenshots.
const devHistory = (): DevHistory | null =>
	__DEV__ ? ((globalThis as { __btrFakeSpending?: DevHistory }).__btrFakeSpending ?? null) : null

/** The newest point where every kind's history is whole, from the kinds Roblox stopped paging. */
const cutoffOf = async (userId: number, records: readonly SpendRecord[], kinds: readonly ScanKind[]) => {
	const oldest = new Map<string, number>()

	for (const record of records) {
		if (!oldest.has(record.kind)) {
			oldest.set(record.kind, record.at)
		}
	}

	let cutoff: number | null = null

	for (const kind of kinds) {
		const at = oldest.get(kind)

		if (at !== undefined && (await getScanState(userId, kind)).reachedLimit) {
			cutoff = Math.max(cutoff ?? at, at)
		}
	}

	return cutoff
}

export const insightsFor = async (
	userId: number,
	range: InsightsRange,
	scope: ScanScope,
): Promise<InsightsAnswer> => {
	const now = Date.now()
	const dev = devHistory()
	const [records, robux, pendingState] = await Promise.all([
		dev?.records ?? getRecords(userId),
		dev?.balance ?? balanceOf(userId),
		dev ? null : getPendingState(userId),
	])
	const cutoff = dev ? null : await cutoffOf(userId, records, scope.kinds)
	// Covers the kinds only the balance reads, which the scan status leaves out.
	const unread =
		!dev &&
		(await Promise.all(scope.kinds.map((kind) => getScanState(userId, kind)))).some(
			(state) => !state.complete,
		)
	// Older than any wait Roblox was seen holding a sale: released since it was read.
	const longest = pendingState?.hold?.max ?? Infinity
	const stillPending = pendingState?.pending.filter((entry) => now - entry.at < longest) ?? []
	const insights = insightsOf(records, range, now)
	insights.payers = await withGroupNames(insights.payers)

	let balance: InsightsAnswer["balance"] = null

	if (robux !== null) {
		const history = balanceHistory(records, robux, now, {
			...(cutoff !== null && { since: cutoff }),
			pending: stillPending,
		})
		balance = {
			line: balanceInRange(history, insights.range.from, insights.range.to),
			robux,
			opening: history.opening,
		}
	}

	return {
		...insights,
		picked: range,
		balance,
		notes: {
			scanning:
				unread ||
				(!dev &&
					((scope.spending && !scope.status.complete) ||
						(scope.earnings && !scope.status.earningsComplete))),
			spendingOff: !scope.spending,
			earningsOff: !scope.earnings,
			cutoff,
			pending: stillPending.reduce((sum, entry) => sum + entry.robux, 0),
		},
	}
}
