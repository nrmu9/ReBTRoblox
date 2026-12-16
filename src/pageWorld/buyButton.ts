import type { InjectedTable } from "@/pageWorld/functions"
import { fiberOf, fields, type Fiber } from "@/pageWorld/types"
import { isFunction } from "@/util/unknown"

const BUTTON = ".shopping-cart-buy-button"
const DIALOG = ".foundation-web-dialog-overlay"
const MAX_DEPTH = 60

/** Sets the item's details to a copy of themselves, which redraws the button under them. */
const redraw = () => {
	let fiber: Fiber | null = fiberOf(document.querySelector(BUTTON))

	for (let depth = 0; fiber && depth < MAX_DEPTH; depth++, fiber = fiber.return) {
		let hook = fields(fields(fiber)?.["memoizedState"])

		while (hook && "next" in hook) {
			const details = fields(hook["memoizedState"])
			const dispatch = fields(hook["queue"])?.["dispatch"]

			if (details && "id" in details && "owned" in details && isFunction(dispatch)) {
				dispatch({ ...details })
				return
			}

			hook = fields(hook["next"])
		}
	}
}

let waiting: MutationObserver | null = null

const redrawOnceClosed = () => {
	if (!document.querySelector(DIALOG)) {
		waiting?.disconnect()
		redraw()
	}
}

export const buyButtonFunctions = {
	// Roblox's item page reads the balance when it draws the Buy button. A redraw would close an open dialog.
	redrawBuyButton: () => {
		waiting ??= new MutationObserver(redrawOnceClosed)
		waiting.observe(document.body, { childList: true, subtree: true })
		redrawOnceClosed()
	},
} satisfies InjectedTable
