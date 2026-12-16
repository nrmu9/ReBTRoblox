import { api, orNull } from "@/api"
import { field, isInt } from "@/api/check"
import { onRobloxResponse } from "@/api/robloxResponses"
import { injectScript } from "@/platform/messaging"
import { currentPage } from "@/runtime/page"
import { SECOND } from "@/util/time"
import type { UserId } from "@/api/ids"

export interface Balance {
	userId: UserId
	robux: number
	at: number
}

type BalanceListener = (balance: Balance, fromRoblox: boolean) => void

// Roblox refetches this after a purchase, which hands listeners the new balance.
const CURRENCY = /^https:\/\/economy\.roblox\.com\/v1\/users\/(\d+)\/currency(?:\?|$)/i

const FRESH_MS = 30 * SECOND

let known: Balance | null = null
let asking: Promise<number | null> | null = null
const listeners = new Set<BalanceListener>()
const listeningFor = new Set<number>()

const tell = (balance: Balance, fromRoblox: boolean) => {
	known = balance

	for (const listener of listeners) {
		listener(balance, fromRoblox)
	}
}

const remember = (userId: UserId, json: unknown, fromRoblox: boolean) => {
	const robux = field(json, "robux")

	if (isInt(robux)) {
		tell({ userId, robux, at: Date.now() }, fromRoblox)
	}
}

/** Takes a balance another tab learned. This tab's own writes come back here too and aren't newer. */
export const learnBalance = (balance: Balance): void => {
	if (!known || balance.at > known.at) {
		tell(balance, false)
	}
}

/** Follows Roblox's own balance requests, earlier ones included. */
export const listenForBalance = (userId: UserId) => {
	if (listeningFor.has(userId)) {
		return
	}

	listeningFor.add(userId)
	onRobloxResponse(
		(url) => Number(CURRENCY.exec(url)?.[1]) === userId,
		(json) => remember(userId, json, true),
	)
}

/** Asks Roblox only when the known balance is older than maxAge. */
export const getBalance = (userId: UserId, maxAge = FRESH_MS): Promise<number | null> => {
	listenForBalance(userId)

	if (known?.userId === userId && Date.now() - known.at < maxAge) {
		return Promise.resolve(known.robux)
	}

	asking ??= orNull(api.economy.currency({ userId }))
		.then((json) => {
			remember(userId, json, false)
			return known?.userId === userId ? known.robux : null
		})
		.finally(() => {
			asking = null
		})

	return asking
}

/** fromRoblox is true for an answer to one of the page's own requests. */
export const onBalance = (listener: BalanceListener): (() => void) => {
	listeners.add(listener)
	return () => listeners.delete(listener)
}

/** Roblox's purchase dialogs read the balance from this element, not from the header. */
export const setDialogBalance = (robux: number): void => {
	const data = document.getElementById("ItemPurchaseAjaxData")

	if (!data || data.getAttribute("data-user-balance-robux") === String(robux)) {
		return
	}

	data.setAttribute("data-user-balance-robux", String(robux))

	if (currentPage?.name === "itemdetails") {
		injectScript.call("redrawBuyButton")
	}
}
