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

let known: Balance | undefined
let asking: Promise<void> | undefined
let askedAt = 0
const listeners = new Set<BalanceListener>()
let listening = false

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

/** Follows Roblox's own balance requests, earlier ones included. `userId` is always the signed-in user. */
export const listenForBalance = (userId: UserId) => {
	if (listening) {
		return
	}

	listening = true
	onRobloxResponse(
		(url) => Number(CURRENCY.exec(url)?.[1]) === userId,
		(json) => remember(userId, json, true),
	)
}

/**
 * Asks Roblox at most once per maxAge. Null at once when Roblox refuses, which is common on item pages:
 * 30 a minute are allowed and the page itself uses 4.
 */
export const checkBalance = async (userId: UserId, maxAge = FRESH_MS): Promise<number | null> => {
	listenForBalance(userId)

	const now = Date.now()
	const fresh = () => (known && known.at >= now - maxAge ? known.robux : null)

	if (fresh() === null && now - askedAt >= maxAge) {
		askedAt = now
		asking = orNull(api.economy.currency({ userId }, { paced: true })).then((json) =>
			remember(userId, json, false),
		)
	}

	await asking
	return fresh()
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
