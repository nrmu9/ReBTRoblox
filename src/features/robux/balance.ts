import { api, orNull } from "@/api"
import { onRobloxResponse } from "@/api/robloxResponses"
import { SECOND } from "@/util/time"
import type { UserId } from "@/api/ids"

// Roblox refetches this after a purchase, which hands listeners the new balance.
const CURRENCY = /^https:\/\/economy\.roblox\.com\/v1\/users\/(\d+)\/currency(?:\?|$)/i

const FRESH_MS = 30 * SECOND

let known: { userId: UserId; robux: number; at: number } | null = null
let asking: Promise<number | null> | null = null
const listeners = new Set<(robux: number) => void>()
const listeningFor = new Set<number>()

const remember = (userId: UserId, json: unknown) => {
	const robux = (json as { robux?: unknown } | null)?.robux

	if (!Number.isSafeInteger(robux)) {
		return
	}

	known = { userId, robux: robux as number, at: Date.now() }

	for (const listener of listeners) {
		listener(robux as number)
	}
}

const listen = (userId: UserId) => {
	if (listeningFor.has(userId)) {
		return
	}

	listeningFor.add(userId)
	onRobloxResponse(
		(url) => Number(CURRENCY.exec(url)?.[1]) === userId,
		(json) => remember(userId, json),
	)
}

export const getBalance = (userId: UserId): Promise<number | null> => {
	listen(userId)

	if (known?.userId === userId && Date.now() - known.at < FRESH_MS) {
		return Promise.resolve(known.robux)
	}

	asking ??= orNull(api.economy.currency({ userId }))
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
