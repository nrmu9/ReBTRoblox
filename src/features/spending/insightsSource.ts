import { api, orNull } from "@/api"
import { netRefunds, type ScanStatus, type SpendRecord } from "@/features/spending/data"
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
import { reconcile, TOTALS_WINDOWS, type Totals, type TotalsWindow } from "@/features/spending/reconcile"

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
	/** Robux, in or out, that Roblox's totals have and the history hasn't read yet; the line takes them from the totals. */
	unread: number
}

export interface InsightsAnswer extends Insights {
	/** The range asked for, which range resolves. */
	picked: InsightsRange
	/** Null when the balance couldn't be read. */
	balance: { line: BalancePoint[]; robux: number; opening: number } | null
	notes: InsightsNotes
	/** Kinds behind Roblox's totals, for the scan to read again. */
	stale: string[]
}

export interface ScanScope {
	spending: boolean
	earnings: boolean
	kinds: readonly ScanKind[]
	status: ScanStatus
}

const BALANCE_FRESH = 30e3

let known: { userId: number; robux: number; at: number } | null = null

/** A balance read before the newest transaction read would undo it twice. */
const balanceOf = async (userId: number, newest: number): Promise<number | null> => {
	if (known?.userId === userId && Date.now() - known.at < BALANCE_FRESH && newest <= known.at) {
		return known.robux
	}

	const answer = await orNull(api.economy.currency({ userId }))

	if (answer) {
		known = { userId, robux: answer.robux, at: Date.now() }
	}

	return answer?.robux ?? null
}

let totalsRead: { userId: number; at: number; totals: Totals } | null = null

/** Roblox's totals for the last day, week and month, read together with the balance. */
const totalsOf = async (userId: number): Promise<{ at: number; totals: Totals }> => {
	if (totalsRead?.userId === userId && Date.now() - totalsRead.at < BALANCE_FRESH) {
		return totalsRead
	}

	const at = Date.now()
	const windows = Object.keys(TOTALS_WINDOWS) as TotalsWindow[]
	const answers = await Promise.all(
		windows.map((timeFrame) => orNull(api.economy.transactionTotals({ userId, timeFrame }))),
	)
	const totals: Totals = {}

	// A window Roblox didn't answer ends the spans there, as each one splits from the last.
	for (const [index, answer] of answers.entries()) {
		if (!answer) {
			break
		}

		totals[windows[index]!] = answer
	}

	totalsRead = { userId, at, totals }
	return totalsRead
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
	const records = dev?.records ?? (await getRecords(userId))
	const [robux, pendingState, read] = await Promise.all([
		dev?.balance ?? balanceOf(userId, records.at(-1)?.at ?? 0),
		dev ? null : getPendingState(userId),
		dev ? null : totalsOf(userId),
	])
	const cutoff = dev ? null : await cutoffOf(userId, records, scope.kinds)
	// Covers the kinds only the balance reads, which the scan status leaves out.
	const unscanned =
		!dev &&
		(await Promise.all(scope.kinds.map((kind) => getScanState(userId, kind)))).some(
			(state) => !state.complete,
		)
	// Older than any wait Roblox was seen holding a sale: released since it was read.
	const longest = pendingState?.hold?.max ?? Infinity
	const stillPending = pendingState?.pending.filter((entry) => now - entry.at < longest) ?? []
	const insights = insightsOf(netRefunds(records), range, now)
	insights.payers = await withGroupNames(insights.payers)

	const reconciled = read ? reconcile(records, read.totals, read.at) : { unread: [], stale: [] }
	let balance: InsightsAnswer["balance"] = null

	if (robux !== null) {
		const history = balanceHistory(records, robux, now, {
			...(cutoff !== null && { since: cutoff }),
			pending: stillPending,
			unread: reconciled.unread,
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
				unscanned ||
				(!dev &&
					((scope.spending && !scope.status.complete) ||
						(scope.earnings && !scope.status.earningsComplete))),
			spendingOff: !scope.spending,
			earningsOff: !scope.earnings,
			cutoff,
			pending: stillPending.reduce((sum, entry) => sum + entry.robux, 0),
			unread: reconciled.unread.reduce((sum, entry) => sum + Math.abs(entry.robux), 0),
		},
		stale: reconciled.stale.filter((kind) => (scope.kinds as readonly string[]).includes(kind)),
	}
}
