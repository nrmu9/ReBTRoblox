import { backgroundScript, injectScript } from "@/core/messaging"
import { pageInit } from "@/core/page"
import { RobuxToCash } from "@/feat/robuxToCash"
import { SETTINGS } from "@/feat/settings"
import { initSpendingBreakdown, type Side } from "@/feat/spending/breakdown"
import { initPendingSoon } from "@/feat/spending/pendingSoon"
import { initTotalEarned } from "@/feat/spending/totalEarned"
import { initTotalSpent } from "@/feat/spending/totalSpent"
import { loggedInUserPromise, onPageLoad, onPageReset } from "@/pages/common"

pageInit.money = () => {
	if (RobuxToCash.isEnabled()) {
		injectScript.call("money")
	}

	const totalSpent = SETTINGS.get("transactions.totalSpent")
	const breakdown = SETTINGS.get("transactions.spendingBreakdown")
	const totalEarned = SETTINGS.get("transactions.totalEarned")
	const revenue = SETTINGS.get("transactions.revenueBreakdown")
	const pendingSoon = SETTINGS.get("transactions.pendingSoon")
	const sides: Side[] = [
		...(breakdown ? (["spending"] as const) : []),
		...(revenue ? (["revenue"] as const) : []),
	]

	if (totalSpent || breakdown || totalEarned || revenue || pendingSoon) {
		let spending: AbortController | null = null

		onPageLoad(() => {
			spending?.abort()
			const { signal } = (spending = new AbortController())

			void loggedInUserPromise.then((userId) => {
				if (userId <= 0 || signal.aborted) {
					return
				}

				// New purchases and sales show up soon after opening the page, rather than at the next check.
				if (totalSpent || breakdown) {
					backgroundScript.send("spendingRefresh", userId)
				}

				if (totalEarned || revenue) {
					backgroundScript.send("earningsRefresh", userId)
				}

				if (totalSpent) {
					initTotalSpent(userId, signal)
				}

				if (totalEarned) {
					initTotalEarned(userId, signal)
				}

				if (sides.length) {
					initSpendingBreakdown(userId, sides, signal)
				}

				if (pendingSoon) {
					initPendingSoon(userId, signal)
				}
			})
		})

		onPageReset(() => spending?.abort())
	}
}
