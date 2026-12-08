import { backgroundScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import type { JoinLookup, ServerAddress, ServerDetails, ServerLocation } from "@/platform/messages"
import { isUnitedStates } from "@/features/servers/format"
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

const locateServer = (details: ServerAddress): ServerDetails => {
	if (!details.success) {
		switch (details.status) {
			// The card says it is full elsewhere. The region chip stays a region.
			case JoinStatus.Full:
			case JoinStatus.ServerFull:
				return {
					success: false,
					status: details.status,
					statusText: "Unknown",
					statusTextLong: "Unable to fetch server location: Server is full",
				}
			case JoinStatus.Denied:
				return {
					success: false,
					status: details.status,
					statusText: "Unknown",
					statusTextLong: "Unable to fetch server location: You do not have access to this place",
				}
			case null:
				return {
					success: false,
					status: null,
					statusText: "Unknown",
					statusTextLong: "Unable to fetch server location: Roblox did not answer",
				}
			default:
				return {
					success: false,
					status: details.status,
					statusText: "Unknown",
					statusTextLong: `Unable to fetch server location: Unknown status ${details.status}`,
				}
		}
	}

	// The background places the address (src/features/servers/locations.ts).
	const { address, location } = details

	if (!location) {
		if (__DEV__ && !unplacedAddresses.has(address)) {
			unplacedAddresses.add(address)
			console.warn("[btr] no region for server address", address)
		}

		return {
			success: false,
			address: address,
			statusText: "Unknown",
			statusTextLong: `Unknown server address ${address}`,
		}
	}

	return {
		success: true,
		address: address,
		location: location,
	}
}

const resolveServerDetails = (details: ServerAddress): ServerDetails =>
	details.success
		? { ...locateServer(details), ...(details.info ? { info: details.info } : {}) }
		: { ...locateServer(details), message: details.message ?? null }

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

/** Written the way the server cards write it, with states for the US. */
export const regionLabel = (location: ServerLocation | null | undefined): string =>
	location
		? `${location.city}, ${isUnitedStates(location) ? location.region?.code : location.country.code}`
		: ""

export const getCachedServerLocation = (jobId: string): ServerLocation | null =>
	getCachedServerDetails(jobId)?.location ?? null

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
					resolve(resolveServerDetails(details))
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
