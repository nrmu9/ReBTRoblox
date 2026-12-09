import type { SpendRecord } from "@/features/spending/data"
import { netOf } from "@/features/spending/history"
import { DAY } from "@/util/time"

// Compares Roblox's own totals with the history read so far. No browser APIs, so it can be unit tested.

/** Roblox's transaction-totals windows, which end now. */
export const TOTALS_WINDOWS = { Day: DAY, Week: 7 * DAY, Month: 30 * DAY } as const
export type TotalsWindow = keyof typeof TOTALS_WINDOWS
/** Shortest first. Each span between windows is split from the one before. */
export const WINDOW_ORDER = ["Day", "Week", "Month"] as const satisfies readonly TotalsWindow[]

export type Totals = Partial<Record<TotalsWindow, Record<string, unknown>>>

interface TotalsGroup {
	/** Roblox's total names, in and out, summed. */
	totals: readonly string[]
	/** Our record kinds whose net is the same Robux. */
	kinds: readonly string[]
	/** Roblox counts these when it releases them rather than when they were made. */
	pends?: boolean
}

// Sales aren't here: Roblox totals them on release, but a record only has the day of the sale.
export const TOTALS_GROUPS: readonly TotalsGroup[] = [
	{ totals: ["purchasesTotal"], kinds: ["Purchase"] },
	{ totals: ["currencyPurchasesTotal"], kinds: ["CurrencyPurchase"] },
	{ totals: ["premiumStipendsTotal"], kinds: ["PremiumStipend"] },
	{
		totals: ["tradeSystemEarningsTotal", "tradeSystemCostsTotal"],
		kinds: ["TradeRobux", "TradeRobuxEarned"],
	},
	{ totals: ["groupPayoutsTotal"], kinds: ["GroupPayout"], pends: true },
	{ totals: ["premiumPayoutsTotal"], kinds: ["EngagementPayout"] },
	{ totals: ["groupPremiumPayoutsTotal"], kinds: ["GroupEngagementPayout"] },
	{
		totals: ["developerExchangeTotal", "adSpendTotal", "individualToGroupTotal", "csAdjustmentTotal"],
		kinds: ["DevEx", "AdSpend", "IndividualToGroup", "CSAdjustment", "Returned"],
	},
	{ totals: ["adsRevsharePayoutsTotal"], kinds: ["AdsRevsharePayout"] },
	{ totals: ["groupAdsRevsharePayoutsTotal"], kinds: ["GroupAdsRevsharePayout"] },
	{
		totals: ["subscriptionsRevshareTotal", "subscriptionsRevshareOutgoingTotal"],
		kinds: ["SubscriptionsRevsharePayout"],
	},
	{
		totals: ["groupSubscriptionsRevshareTotal", "groupSubscriptionsRevshareOutgoingTotal"],
		kinds: ["GroupSubscriptionsRevsharePayout"],
	},
	{ totals: ["publishingAdvanceRebatesTotal"], kinds: ["PublishingAdvanceRebates"] },
	{ totals: ["affiliatePayoutTotal"], kinds: ["AffiliatePayout"] },
	{
		totals: ["licensingPaymentTotal", "licensingPaymentClawbackOutgoingTotal"],
		kinds: ["LicensingPayment"],
	},
	{
		totals: ["incomingRobuxTransferTotal", "outgoingRobuxTransferTotal"],
		kinds: ["CurrencyTransfer", "CurrencyTransferSent"],
	},
	{
		totals: ["robloxSelectIncomingTotal", "robloxSelectOutgoingTotal"],
		kinds: ["RobloxSelectTransfer", "RobloxSelectTransferSent"],
	},
	{ totals: ["privateServerEngagementPayoutsTotal"], kinds: ["PrivateServerEngagementPayout"] },
	{ totals: ["creatorRewardsPayoutsTotal"], kinds: ["CreatorRewardsPayout"] },
	{ totals: ["subscriptionReferralPayoutsTotal"], kinds: ["SubscriptionReferralPayout"] },
]

/** Robux that Roblox's totals have and the history doesn't yet, put at the newest end of the span they're in. */
export interface Unread {
	at: number
	robux: number
}

export interface Reconciled {
	unread: Unread[]
	/** Kinds whose history is behind Roblox's totals, with the shortfall in each window. These are read again. */
	stale: Record<string, string>
}

const amount = (totals: Record<string, unknown>, name: string): number | null => {
	const value = totals[name]
	return typeof value === "number" && Number.isFinite(value) ? value : null
}

/** What each window's totals say the history is missing, split into the spans between the windows. */
export const reconcile = (records: readonly SpendRecord[], totals: Totals, now: number): Reconciled => {
	const windows = WINDOW_ORDER.flatMap((window) => {
		const answer = totals[window]
		return answer ? [{ window, answer }] : []
	})
	const pending = windows.some(({ answer }) => (amount(answer, "pendingRobuxTotal") ?? 0) !== 0)
	const unread = new Map<number, number>()
	const stale: Record<string, string> = {}
	const oldest = now - Math.max(0, ...windows.map(({ window }) => TOTALS_WINDOWS[window]))
	const recent = records.filter((record) => record.at > oldest && record.at <= now)

	for (const group of TOTALS_GROUPS) {
		if (group.pends && pending) {
			continue
		}

		const kinds = new Set(group.kinds)
		let counted = 0
		const behind: number[] = []

		for (const [index, { window, answer }] of windows.entries()) {
			const values = group.totals.map((name) => amount(answer, name))

			if (!values.every((value) => value !== null)) {
				break
			}

			const from = now - TOTALS_WINDOWS[window]
			const read = recent
				.filter((record) => record.at > from && kinds.has(record.kind))
				.reduce((sum, record) => sum + netOf(record), 0)
			const missing = values.reduce((sum, value) => sum + value, 0) - read

			if (missing !== counted) {
				const previous = windows[index - 1]
				// The newest end of the span, as nothing says when in it they happened.
				const at = previous ? now - TOTALS_WINDOWS[previous.window] : now
				unread.set(at, (unread.get(at) ?? 0) + missing - counted)
			}

			behind.push(missing)
			counted = missing
		}

		if (behind.some((robux) => robux !== 0)) {
			group.kinds.forEach((kind) => (stale[kind] = behind.join()))
		}
	}

	return {
		unread: [...unread]
			.filter(([, robux]) => robux !== 0)
			.map(([at, robux]) => ({ at, robux }))
			.toSorted((a, b) => a.at - b.at),
		stale,
	}
}
