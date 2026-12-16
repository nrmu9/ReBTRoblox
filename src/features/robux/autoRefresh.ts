import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { storage } from "@/platform/extensionStorage"
import {
	getBalance,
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

const share = async (balance: Balance) => {
	const { robuxBalance: last } = await storage.get("robuxBalance")

	if (last?.userId !== balance.userId || last.robux !== balance.robux) {
		await storage.set("robuxBalance", balance)
	}
}

export const startRobuxRefresh = (userId: UserId, signal: AbortSignal): void => {
	// What the header shows. Null when Roblox's server sent it with the page.
	let shown: number | null = null

	const show = (robux: number) => {
		if (document.hidden) {
			return
		}

		if (robux !== shown) {
			shown = robux
			// Roblox's header asks for the balance again on this.
			window.dispatchEvent(new CustomEvent("navigation-update-user-currency"))
		}

		setDialogBalance(robux)
	}

	const check = async (maxAge = RECENT_MS) => {
		if (document.hidden) {
			return
		}

		const robux = await getBalance(userId, maxAge)

		if (robux !== null && !signal.aborted) {
			show(robux)
		}
	}

	const stop = onBalance((balance, fromRoblox) => {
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
