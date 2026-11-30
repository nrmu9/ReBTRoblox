import type { Feature } from "@/core/features/define"
import { groupAdminCashFeature, transactionsCashFeature } from "@/feat/robux/pageCash"
import {
	groupPendingSoonFeature,
	pendingSoonFeature,
	spendingBreakdownFeature,
	spendingRefreshFeature,
	totalEarnedFeature,
	totalSpentFeature,
} from "@/feat/spending/pages"

// Transactions and community configure pages, run from js/pages/spending.js; each list starts in order.

export const money = [
	transactionsCashFeature,
	spendingRefreshFeature,
	totalSpentFeature,
	totalEarnedFeature,
	spendingBreakdownFeature,
	pendingSoonFeature,
] as const satisfies readonly Feature<string, "money">[]

export const groupadmin = [
	groupAdminCashFeature,
	groupPendingSoonFeature,
] as const satisfies readonly Feature<string, "groupadmin">[]
