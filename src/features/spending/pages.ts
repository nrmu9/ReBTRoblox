import { defineFeature, type FeatureContext } from "@/runtime/define"
import { backgroundScript } from "@/platform/messaging"
import { on } from "@/dom/events"
import { loggedInUserPromise } from "@/runtime/user"
import { initSpendingBreakdown, type Side } from "@/features/spending/breakdown"
import { initGroupPendingSoon, initPendingSoon } from "@/features/spending/pendingSoon"
import { initTotalEarned } from "@/features/spending/totalEarned"
import { initTotalSpent } from "@/features/spending/totalSpent"

// Read once at page load, as the tables they draw can't be taken back out.

/** Your user id, or null when signed out or the page has moved on. */
const signedIn = async ({ signal }: FeatureContext): Promise<number | null> => {
	const userId = await loggedInUserPromise
	return userId > 0 && !signal.aborted ? userId : null
}

/** New purchases and sales show up soon after opening the page, rather than at the next check. */
export const spendingRefreshFeature = defineFeature({
	id: "spendingRefresh",
	pages: "money",
	async run(ctx) {
		const userId = await signedIn(ctx)

		if (userId === null) {
			return
		}

		const insights = ctx.settings.get("transactions.insights")
		const spending =
			ctx.settings.get("transactions.totalSpent") ||
			ctx.settings.get("transactions.spendingBreakdown") ||
			insights
		const earnings =
			ctx.settings.get("transactions.totalEarned") ||
			ctx.settings.get("transactions.revenueBreakdown") ||
			insights

		const refresh = () => {
			if (spending) {
				backgroundScript.send("spendingRefresh", userId)
			}

			if (earnings) {
				backgroundScript.send("earningsRefresh", userId)
			}
		}

		refresh()

		// Coming back from buying in another tab reads what's new; the views redraw when the scan announces it.
		on(document, "visibilitychange", () => document.visibilityState === "visible" && refresh(), {
			signal: ctx.signal,
		})
	},
})

export const totalSpentFeature = defineFeature({
	id: "totalSpent",
	settings: "transactions.totalSpent",
	pages: "money",
	live: false,
	async run(ctx) {
		const userId = await signedIn(ctx)

		if (userId !== null) {
			initTotalSpent(userId, ctx.signal)
		}
	},
})

export const totalEarnedFeature = defineFeature({
	id: "totalEarned",
	settings: "transactions.totalEarned",
	pages: "money",
	live: false,
	async run(ctx) {
		const userId = await signedIn(ctx)

		if (userId !== null) {
			initTotalEarned(userId, ctx.signal)
		}
	},
})

/** Spending, Revenue and Insights share one table with a tab each, so any of their settings starts it. */
export const spendingBreakdownFeature = defineFeature({
	id: "spendingBreakdown",
	pages: "money",
	async run(ctx) {
		const sides: Side[] = [
			...(ctx.settings.get("transactions.spendingBreakdown") ? (["spending"] as const) : []),
			...(ctx.settings.get("transactions.revenueBreakdown") ? (["revenue"] as const) : []),
		]

		const insights = ctx.settings.get("transactions.insights")

		if (!sides.length && !insights) {
			return
		}

		const userId = await signedIn(ctx)

		if (userId !== null) {
			initSpendingBreakdown(userId, sides, insights, ctx.signal)
		}
	},
})

export const pendingSoonFeature = defineFeature({
	id: "pendingSoon",
	settings: "transactions.pendingSoon",
	pages: "money",
	live: false,
	async run(ctx) {
		const userId = await signedIn(ctx)

		if (userId !== null) {
			initPendingSoon(userId, ctx.signal)
		}
	},
})

// Never stopped, as before: its row stays and a second start would add another.
let groupPendingStarted = false

/** The same, for a community's pending Robux on its configure page. */
export const groupPendingSoonFeature = defineFeature({
	id: "groupPendingSoon",
	settings: "transactions.pendingSoon",
	pages: "groupadmin",
	live: false,
	run() {
		const groupId = Number(new URLSearchParams(location.search).get("id"))

		if (groupPendingStarted || !Number.isSafeInteger(groupId) || groupId <= 0) {
			return
		}

		groupPendingStarted = true
		initGroupPendingSoon(groupId, new AbortController().signal)
	},
})
