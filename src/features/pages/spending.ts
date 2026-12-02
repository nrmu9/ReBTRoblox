import type { Feature } from "@/runtime/define"
import { groupAdminCashFeature, transactionsCashFeature } from "@/features/robux/pageCash"
import {
	groupPendingSoonFeature,
	pendingSoonFeature,
	spendingBreakdownFeature,
	spendingRefreshFeature,
	totalEarnedFeature,
	totalSpentFeature,
} from "@/features/spending/pages"
import { transactionControlsFeature } from "@/features/spending/pageControls"

// Transactions and community configure pages, run from js/pages/spending.js; each list starts in order.

export const money = [
	transactionsCashFeature,
	spendingRefreshFeature,
	totalSpentFeature,
	totalEarnedFeature,
	spendingBreakdownFeature,
	pendingSoonFeature,
	transactionControlsFeature,
] as const satisfies readonly Feature<string, "money">[]

export const groupadmin = [
	groupAdminCashFeature,
	groupPendingSoonFeature,
] as const satisfies readonly Feature<string, "groupadmin">[]
