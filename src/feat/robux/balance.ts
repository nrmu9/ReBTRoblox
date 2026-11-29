import { getJson } from "@/core/util"
import { onRobloxResponse } from "@/feat/robloxResponses"

// Roblox refetches this after a purchase, so listeners hear the new balance for free.
const CURRENCY = /^https:\/\/economy\.roblox\.com\/v1\/users\/(\d+)\/currency(?:\?|$)/i

const FRESH_MS = 30e3

let known: { userId: number; robux: number; at: number } | null = null
let asking: Promise<number | null> | null = null
const listeners = new Set<(robux: number) => void>()
const listeningFor = new Set<number>()

const remember = (userId: number, json: unknown) => {
	const robux = (json as { robux?: unknown } | null)?.robux

	if (!Number.isSafeInteger(robux)) {
		return
	}

	known = { userId, robux: robux as number, at: Date.now() }

	for (const listener of listeners) {
		listener(robux as number)
	}
}

const listen = (userId: number) => {
	if (listeningFor.has(userId)) {
		return
	}

	listeningFor.add(userId)
	onRobloxResponse(
		(url) => Number(CURRENCY.exec(url)?.[1]) === userId,
		(json) => remember(userId, json),
	)
}

export const getBalance = (userId: number): Promise<number | null> => {
	listen(userId)

	if (known?.userId === userId && Date.now() - known.at < FRESH_MS) {
		return Promise.resolve(known.robux)
	}

	asking ??= getJson(`https://economy.roblox.com/v1/users/${userId}/currency`)
		.then((json) => {
			remember(userId, json)
			return known?.userId === userId ? known.robux : null
		})
		.finally(() => {
			asking = null
		})

	return asking
}

export const onBalance = (listener: (robux: number) => void): (() => void) => {
	listeners.add(listener)
	return () => listeners.delete(listener)
}
