import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { storage } from "@/platform/extensionStorage"
import {
	checkBalance,
	learnBalance,
	listenForBalance,
	onBalance,
	setDialogBalance,
	type Balance,
} from "@/features/robux/balance"
import { SECOND } from "@/util/time"
import type { UserId } from "@/api/ids"

const BUY_BUTTON = ".PurchaseButton, .shopping-cart-buy-button"
/** Returning to a tab fires both focus and visibilitychange. */
const RECENT_MS = 10 * SECOND
const RETRY_MS = 30 * SECOND

const share = async (balance: Balance) => {
	const { robuxBalance: last } = await storage.get("robuxBalance")

	if (last?.userId !== balance.userId || last.robux !== balance.robux) {
		await storage.set("robuxBalance", balance)
	}
}

export const startRobuxRefresh = (userId: UserId, signal: AbortSignal): void => {
	// What the header shows. Null when Roblox's server sent it with the page.
	let shown: number | null = null
	let refreshing = false

	const show = (robux: number) => {
		if (document.hidden || signal.aborted) {
			return
		}

		if (robux !== shown) {
			shown = robux
			refreshing = true
			// Roblox's header asks for the balance again on this.
			window.dispatchEvent(new CustomEvent("navigation-update-user-currency"))
		}

		setDialogBalance(robux)
	}

	const check = async (maxAge = RECENT_MS) => {
		// A page this new came with a fresh balance, or is asking for it. Firefox fires focus while it loads.
		if (document.hidden || Date.now() - performance.timeOrigin < maxAge) {
			return
		}

		const robux = await checkBalance(userId, maxAge)

		if (robux !== null) {
			show(robux)
		} else if (!maxAge) {
			setTimeout(() => void check(), RETRY_MS)
		}
	}

	const stop = onBalance((balance, fromRoblox) => {
		// Passing on the header's answer would keep two windows asking in turns while a balance keeps moving.
		if (fromRoblox && refreshing) {
			refreshing = false
			shown = balance.robux
			setDialogBalance(balance.robux)
			return
		}

		if (fromRoblox) {
			shown ??= balance.robux
		}

		void share(balance)
		show(balance.robux)
	})
	signal.addEventListener("abort", stop, { once: true })
	listenForBalance(userId)

	on(document, "visibilitychange", () => void check(), { signal })
	on(window, "focus", () => void check(), { signal })
	on(document, "pointerover", BUY_BUTTON, () => void check(), { signal })

	storage.onChanged(
		"robuxBalance",
		({ robuxBalance }) => {
			const next = robuxBalance?.newValue

			if (next?.userId === userId) {
				learnBalance(next)
			}
		},
		{ signal },
	)

	// Sent by Roblox when something was bought, here or elsewhere.
	storage.onChanged("assetOwnershipChangedAt", () => void check(0), { signal })
}

export const robuxAutoRefreshFeature = defineFeature({
	id: "robuxAutoRefresh",
	settings: "general.robuxAutoRefresh",
	pages: "www",
	async run(ctx) {
		const userId = await loggedInUserPromise

		if (userId > 0 && !ctx.signal.aborted) {
			startRobuxRefresh(userId, ctx.signal)
		}
	},
})
