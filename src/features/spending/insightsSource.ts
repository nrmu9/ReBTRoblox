import { api, orNull } from "@/api"
import { storage } from "@/platform/extensionStorage"
import { delay } from "@/util"
import { isOneOf } from "@/platform/pageInput"
import { isSale } from "@/features/spending/earnData"
import { netRefunds, type ScanStatus, type SpendRecord } from "@/features/spending/data"
import {
	balanceHistory,
	balanceInRange,
	insightsOf,
	netOf,
	type BalancePoint,
	type Insights,
	type InsightsRange,
} from "@/features/spending/history"
import { withGroupNames } from "@/features/spending/groupNames"
import {
	getPendingState,
	getRecords,
	getScanStates,
	stateOf,
	type ScanKind,
	type ScanState,
} from "@/features/spending/store"
import { reconcile, TOTALS_WINDOWS, type Totals, type TotalsWindow } from "@/features/spending/reconcile"
import type { UserId } from "@/api/ids"

// Background only. The Insights tab's numbers are worked out here so the page stays quick.

export interface InsightsNotes {
	/** The first read of the history isn't done. */
	scanning: boolean
	/** Purchases, or sales and payouts, aren't read because their settings are off. */
	spendingOff: boolean
	earningsOff: boolean
	/** Roblox stopped paging some kind of history here, so the balance line starts at it. */
	cutoff: number | null
	/** Robux still pending from sales, left out of the balance line until released. */
	pending: number
	/** Robux in or out that Roblox's totals have and the history hasn't read yet. The line takes them from the totals. */
	unread: number
}

export interface InsightsAnswer extends Insights {
	/** The range as asked for. range holds the resolved one. */
	picked: InsightsRange
	/** Null when the balance couldn't be read. */
	balance: { line: BalancePoint[]; robux: number; opening: number } | null
	notes: InsightsNotes
	/** Kinds behind Roblox's totals and by how much. The scan reads them again. */
	stale: Record<string, string>
	/** A newer balance and totals are being read. Asking again with wait returns them. */
	updating: boolean
}

export interface ScanScope {
	spending: boolean
	earnings: boolean
	kinds: readonly ScanKind[]
	status: ScanStatus
	/** Waits for a fresh balance and totals instead of using the last ones read. */
	wait: boolean
}

// Roblox lets its totals be read 10 times a minute at most, its own page's reads included.
const LIVE_FRESH = 5 * 60e3
const LIVE_RETRY = 60e3
// A page that asked to wait still draws what it has, if Roblox takes this long.
const LIVE_PATIENCE = 10e3

/** The balance and Roblox's totals for the last day, week and month, read together. */
export interface LiveTotals {
	userId: UserId
	at: number
	robux: number
	totals: Totals
}

let live: LiveTotals | null = null
let asking: { userId: UserId; at: number; answer: Promise<void> } | null = null

const liveKept = storage.get("spendingLive").then((data) => {
	live ??= data.spendingLive ?? null
})

const readLive = async (userId: UserId): Promise<void> => {
	const at = Date.now()
	const windows = Object.keys(TOTALS_WINDOWS) as TotalsWindow[]
	const [balance, answers] = await Promise.all([
		orNull(api.economy.currency({ userId })),
		Promise.all(windows.map((timeFrame) => orNull(api.economy.transactionTotals({ userId, timeFrame })))),
	])

	if (!balance) {
		return
	}

	const totals: Totals = {}

	// Each span splits from the previous window, so a window Roblox didn't answer ends the spans there.
	for (const [index, answer] of answers.entries()) {
		if (!answer) {
			break
		}

		totals[windows[index]!] = answer
	}

	live = { userId, at, robux: balance.robux, totals }
	void storage.set("spendingLive", live)
}

/** The last values read, and whether newer ones are on their way. */
const liveOf = async (
	userId: UserId,
	wait: boolean,
): Promise<{ live: LiveTotals | null; updating: boolean }> => {
	await liveKept
	const fresh = live?.userId === userId && Date.now() - live.at < LIVE_FRESH
	let updating = false

	if (!fresh) {
		if (asking?.userId !== userId || Date.now() - asking.at >= LIVE_RETRY) {
			asking = { userId, at: Date.now(), answer: readLive(userId) }
		}

		updating = true

		if (wait) {
			await Promise.race([asking.answer, delay(LIVE_PATIENCE)])
			updating = false
		}
	}

	return { live: live?.userId === userId ? live : null, updating }
}

/** Works out the current balance from one read before the newest transactions. */
export const balanceSince = (robux: number, at: number, records: readonly SpendRecord[]): number =>
	records.reduce(
		// Sales wait to be released, so a new one isn't in the balance yet.
		(sum, record) => (record.at > at && !isSale(record) ? sum + netOf(record) : sum),
		robux,
	)

interface DevHistory {
	records: SpendRecord[]
	balance: number
}

// Dev builds only: a made up history set from the service worker's console, for screenshots.
const devHistory = (): DevHistory | null =>
	__DEV__ ? ((globalThis as { __btrFakeSpending?: DevHistory }).__btrFakeSpending ?? null) : null

/** The newest point where every kind's history is whole, from the kinds Roblox stopped paging. */
const cutoffOf = (
	records: readonly SpendRecord[],
	kinds: readonly ScanKind[],
	scans: Partial<Record<ScanKind, ScanState>>,
) => {
	const oldest = new Map<string, number>()

	for (const record of records) {
		if (!oldest.has(record.kind)) {
			oldest.set(record.kind, record.at)
		}
	}

	let cutoff: number | null = null

	for (const kind of kinds) {
		const at = oldest.get(kind)

		if (at !== undefined && stateOf(scans, kind).reachedLimit) {
			cutoff = Math.max(cutoff ?? at, at)
		}
	}

	return cutoff
}

let lastInsights: { records: readonly SpendRecord[]; key: string; insights: Promise<Insights> } | null = null

// getRecords hands out a new array whenever the history changes.
const cachedInsights = (records: readonly SpendRecord[], range: InsightsRange, now: number) => {
	const key = `${JSON.stringify(range)}:${Math.floor(now / 60e3)}`

	if (lastInsights?.records !== records || lastInsights.key !== key) {
		const insights = insightsOf(netRefunds(records), range, now)
		const named = withGroupNames(insights.payers).then((payers) => ({ ...insights, payers }))
		lastInsights = { records, key, insights: named }
		named.catch(() => {
			if (lastInsights?.insights === named) {
				lastInsights = null
			}
		})
	}

	return lastInsights.insights
}

export const insightsFor = async (
	userId: UserId,
	range: InsightsRange,
	scope: ScanScope,
): Promise<InsightsAnswer> => {
	const now = Date.now()
	const dev = devHistory()
	const records = dev?.records ?? (await getRecords(userId))
	const [found, pendingState] = await Promise.all([
		dev ? { live: null, updating: false } : liveOf(userId, scope.wait),
		dev ? null : getPendingState(userId),
	])
	const read = found.live
	const robux = dev?.balance ?? (read && balanceSince(read.robux, read.at, records))
	const scans = dev ? {} : await getScanStates(userId)
	const cutoff = dev ? null : cutoffOf(records, scope.kinds, scans)
	// Covers the kinds only the balance reads, which the scan status leaves out.
	const unscanned = !dev && scope.kinds.some((kind) => !stateOf(scans, kind).complete)
	// Older than any wait Roblox was seen holding a sale, so released since it was read.
	const longest = pendingState?.hold?.max ?? Infinity
	const stillPending = pendingState?.pending.filter((entry) => now - entry.at < longest) ?? []
	const insights = await cachedInsights(records, range, now)

	const reconciled = read ? reconcile(records, read.totals, read.at) : { unread: [], stale: {} }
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
		stale: Object.fromEntries(
			Object.entries(reconciled.stale).filter(([kind]) => isOneOf(kind, scope.kinds)),
		),
		updating: found.updating,
	}
}
