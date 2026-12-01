import { backgroundScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import type { JoinLookup, ServerAddress, ServerDetails, ServerLocation } from "@/platform/messages"

const gettingServerDetails: Record<string, Promise<ServerDetails>> = {}

/** Roblox opens address ranges before the tables have them, so each one is noted only once. */
const unplacedAddresses = new Set<string>()

/** V4 holds the location the background found, which content scripts can't work out themselves. */
export const SERVER_DETAILS_KEY = "serverDetailsV4-"

const cacheKey = (jobId: string) => `${SERVER_DETAILS_KEY}${jobId}`

/** How long a lookup is kept: a server stays where it is, a refusal may change soon. */
const CACHE_FOUND = 60 * 60e3
const CACHE_REFUSED = 15e3

/** Waits this long for the background, which can stop before it answers. */
const ANSWER_TIMEOUT = 20e3

const locateServer = (details: ServerAddress): ServerDetails => {
	if (!details.success) {
		switch (details.status) {
			// The card says it is full elsewhere; the region chip stays a region.
			case 6:
			case 22:
				return {
					success: false,
					status: details.status,
					statusText: "Unknown",
					statusTextLong: "Couldn't get this server's location: it's full",
				}
			case 12:
				return {
					success: false,
					status: details.status,
					statusText: "Unknown",
					statusTextLong:
						"Couldn't get this server's location: you don't have access to this place",
				}
			case null:
				return {
					success: false,
					status: null,
					statusText: "Unknown",
					statusTextLong: "Couldn't get this server's location: Roblox didn't answer",
				}
			default:
				return {
					success: false,
					status: details.status,
					statusText: "Unknown",
					statusTextLong: `Couldn't get this server's location: unknown status ${details.status}`,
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

const cacheAnswer = (jobId: string, details: ServerAddress) =>
	btrLocalStorage.setItem(cacheKey(jobId), details, {
		expires: Date.now() + (details.success ? CACHE_FOUND : CACHE_REFUSED),
	})

export const getCachedServerDetails = (jobId: string): ServerDetails | null => {
	const cached = btrLocalStorage.getItem<ServerAddress>(cacheKey(jobId))
	return cached ? resolveServerDetails(cached) : null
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

/** Written the way the server cards write it: states for the US. */
export const regionLabel = (location: ServerLocation | null | undefined): string =>
	location
		? `${location.city}, ${location.country.name === "United States" ? location.region?.code : location.country.code}`
		: ""

export const getCachedServerLocation = (jobId: string): ServerLocation | null => {
	const cached = btrLocalStorage.getItem<ServerAddress>(cacheKey(jobId))
	return cached ? (resolveServerDetails(cached).location ?? null) : null
}

export const getServerDetails = (
	placeId: number,
	jobId: string,
	callback: (details: ServerDetails) => void,
) => {
	const cached = btrLocalStorage.getItem<ServerAddress>(cacheKey(jobId))

	if (cached) {
		callback(resolveServerDetails(cached))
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

			// The background can stop before it answers, which drops the reply; not cached.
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
