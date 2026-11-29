import { backgroundScript, injectScript } from "@/core/messaging"
import { pageInit } from "@/core/page"
import { RobuxToCash } from "@/feat/robuxToCash"
import { SETTINGS } from "@/feat/settings"
import { initSpendingBreakdown } from "@/feat/spending/breakdown"
import { initTotalSpent } from "@/feat/spending/totalSpent"
import { loggedInUserPromise, onPageLoad, onPageReset } from "@/pages/common"

pageInit.money = () => {
	if (RobuxToCash.isEnabled()) {
		injectScript.call("money")
	}

	const totalSpent = SETTINGS.get("transactions.totalSpent")
	const breakdown = SETTINGS.get("transactions.spendingBreakdown")

	if (totalSpent || breakdown) {
		let spending: AbortController | null = null

		onPageLoad(() => {
			spending?.abort()
			const { signal } = (spending = new AbortController())

			void loggedInUserPromise.then((userId) => {
				if (userId <= 0 || signal.aborted) {
					return
				}

				// New purchases show up soon after opening the page, rather than at the next check.
				backgroundScript.send("spendingRefresh", userId)

				if (totalSpent) {
					initTotalSpent(userId, signal)
				}

				if (breakdown) {
					initSpendingBreakdown(userId, signal)
				}
			})
		})

		onPageReset(() => spending?.abort())
	}
}
