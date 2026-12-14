import { backgroundScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import type { JoinLookup, ServerAddress, ServerDetails, ServerLocation } from "@/platform/messages"
import { locationOf } from "@/features/servers/format"
export { regionLabel } from "@/features/servers/format"
import { HOUR, SECOND } from "@/util/time"
import { JoinStatus } from "@/api/enums"

const gettingServerDetails: Record<string, Promise<ServerDetails>> = {}

/** Roblox opens address ranges before the tables have them, so each one is noted only once. */
const unplacedAddresses = new Set<string>()

/** V4 holds the location the background found, which content scripts can't work out themselves. */
export const SERVER_DETAILS_KEY = "serverDetailsV4-"

const cacheKey = (jobId: string) => `${SERVER_DETAILS_KEY}${jobId}` as const

const CACHE_FOUND = HOUR
const CACHE_REFUSED = 15 * SECOND
const CACHE_ENDED = 6 * HOUR

const remembered = new Map<string, { details: ServerDetails; expires: number }>()

let answered = 0

export const lookupsKept = (): number => answered

/** Waits this long for the background, which can stop before it answers. */
const ANSWER_TIMEOUT = 20 * SECOND

const resolveServerDetails = (details: ServerAddress): ServerDetails => {
	if (!details.success) {
		return { kind: "refused", status: details.status, message: details.message ?? null }
	}

	// The background places the address (src/features/servers/locations.ts).
	const { address, location } = details
	const info = details.info ? { info: details.info } : {}

	if (!location) {
		if (__DEV__ && !unplacedAddresses.has(address)) {
			unplacedAddresses.add(address)
			console.warn("[btr] no region for server address", address)
		}

		return { kind: "unplaced", address, ...info }
	}

	return { kind: "located", address, location, ...info }
}

const keptFor = (details: ServerAddress) =>
	details.success ? CACHE_FOUND : details.status === JoinStatus.Ended ? CACHE_ENDED : CACHE_REFUSED

const cacheAnswer = (jobId: string, details: ServerAddress) => {
	const expires = Date.now() + keptFor(details)
	btrLocalStorage.setItem(cacheKey(jobId), details, { expires })
	remembered.set(jobId, { details: resolveServerDetails(details), expires })
	answered++
}

export const getCachedServerDetails = (jobId: string): ServerDetails | null => {
	const kept = remembered.get(jobId)

	if (kept && kept.expires > Date.now()) {
		return kept.details
	}

	const cached = btrLocalStorage.getItem(cacheKey(jobId))

	if (!cached) {
		remembered.delete(jobId)
		return null
	}

	// Another tab may change it, so memory hits expire quickly.
	const details = resolveServerDetails(cached)
	remembered.set(jobId, { details, expires: Date.now() + CACHE_REFUSED })
	return details
}

/** Kept like any other lookup, so the server list can show it without asking again. */
export const lookUpJoin = (lookup: JoinLookup): Promise<ServerDetails> =>
	new Promise((resolve) => {
		const timeout = setTimeout(
			() => resolve(resolveServerDetails({ success: false, status: null })),
			ANSWER_TIMEOUT,
		)

		backgroundScript.send("getJoinInfo", lookup, (answer) => {
			clearTimeout(timeout)
			const details: ServerAddress = answer ?? { success: false, status: null }
			const jobId = details.success ? details.info?.jobId : null

			if (jobId) {
				cacheAnswer(jobId, details)
			}

			resolve(resolveServerDetails(details))
		})
	})

export const getCachedServerLocation = (jobId: string): ServerLocation | null =>
	locationOf(getCachedServerDetails(jobId)) ?? null

const detailListeners = new Set<(details: ServerDetails) => void>()

/** Every server looked up from now on, shown or not. */
export const onServerDetails = (listener: (details: ServerDetails) => void, signal: AbortSignal): void => {
	detailListeners.add(listener)
	signal.addEventListener("abort", () => detailListeners.delete(listener), { once: true })
}

export const getServerDetails = (
	placeId: number,
	jobId: string,
	callback: (details: ServerDetails) => void,
) => {
	const cached = getCachedServerDetails(jobId)

	if (cached) {
		callback(cached)
		return
	}

	let promise = gettingServerDetails[jobId]

	if (!promise) {
		promise = gettingServerDetails[jobId] = new Promise((resolve) => {
			const finish = (details: ServerAddress) => {
				clearTimeout(timeout)

				if (gettingServerDetails[jobId] === promise) {
					delete gettingServerDetails[jobId]
					const resolved = resolveServerDetails(details)
					resolve(resolved)
					detailListeners.forEach((listener) => listener(resolved))
				}
			}

			// The background can stop before it answers, which drops the reply. Not cached.
			const timeout = setTimeout(() => finish({ success: false, status: null }), ANSWER_TIMEOUT)

			backgroundScript.send("getServerAddress", { placeId, jobId }, (details) => {
				if (!details) {
					finish({ success: false, status: null })
					return
				}

				cacheAnswer(jobId, details)
				finish(details)
			})
		})
	}

	void promise.then(callback)
}
