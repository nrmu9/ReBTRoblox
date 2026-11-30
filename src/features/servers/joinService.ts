import { delay } from "@/util"
import { contentScript } from "@/platform/messaging"
import { api, isApiError } from "@/api"
import { asRobloxClient, clearClientAgent } from "@/platform/netRules"
import type { JoinLookup, ServerAddress } from "@/platform/messages"
import { joinAddress, parseJoinInfo } from "@/features/servers/format"
import { locateAddress } from "@/features/servers/locations"

// Background only: asks gamejoin as Roblox's client and says where the server is.

/** One request, and one more only if Roblox asked us to slow down. */
const askJoinService = async (ask: () => Promise<unknown>): Promise<ServerAddress> => {
	// A refused lookup still says why, in the same shape as an answer.
	const answer = async (): Promise<{ status: number; json: any }> => {
		try {
			return { status: 200, json: await ask() }
		} catch (err) {
			if (isApiError(err) && err.status) {
				return { status: err.status, json: err.data }
			}
			throw err
		}
	}

	let json: any

	// Without an answer the page would wait on this server for good.
	try {
		json = await asRobloxClient(async () => {
			let result = await answer()

			if (result.status === 429) {
				await delay(1000)
				result = await answer()
			}

			return result.json
		})
	} catch {
		return { success: false, status: null }
	}

	const address = joinAddress(json?.joinScript)
	const info = parseJoinInfo(json?.joinScript)

	if (address) {
		const location = locateAddress(address)
		return info ? { success: true, address, location, info } : { success: true, address, location }
	}

	return {
		success: false,
		status: typeof json?.status === "number" ? json.status : null,
		message: typeof json?.message === "string" ? json.message : null,
	}
}

const joinLookup = (lookup: JoinLookup) => () => {
	switch (lookup.kind) {
		case "private":
			return api.gamejoin.privateServer({
				placeId: lookup.placeId,
				accessCode: lookup.accessCode ?? undefined,
				linkCode: lookup.linkCode ?? undefined,
			})
		case "follow":
			return api.gamejoin.friendServer({ userIdToFollow: lookup.userId })
		case "game":
			return api.gamejoin.anyServer({ placeId: lookup.placeId })
	}
}

// Roblox's join service turns bursts away, so card lookups go out a few at a time.
const LOOKUPS_AT_ONCE = 3
const LOOKUP_GAP = 150
let lookupsRunning = 0
const waitingLookups: Array<() => void> = []

const inTurn = async <T>(run: () => Promise<T>): Promise<T> => {
	if (lookupsRunning < LOOKUPS_AT_ONCE) {
		lookupsRunning++
	} else {
		// The slot is handed over by the lookup that frees it.
		await new Promise<void>((resume) => waitingLookups.push(resume))
	}

	try {
		return await run()
	} finally {
		await delay(LOOKUP_GAP)
		const next = waitingLookups.shift()

		if (next) {
			next()
		} else {
			lookupsRunning--
		}
	}
}

export const startJoinService = () => {
	clearClientAgent()

	contentScript.listenAll({
		// Roblox only answers a server lookup made as its client.
		async getServerAddress(info, respond) {
			respond(
				await inTurn(() =>
					askJoinService(() =>
						api.gamejoin.serverInstance({ placeId: info.placeId, gameId: info.jobId }),
					),
				),
			)
		},

		async getJoinInfo(lookup, respond) {
			respond(await askJoinService(joinLookup(lookup)))
		},
	})
}
