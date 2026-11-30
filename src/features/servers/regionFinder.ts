import type { ServerDetails, ServerLocation } from "@/platform/messages"
import { getJson } from "@/util"
import { getCachedServerDetails, getServerDetails } from "@/features/servers/serverDetails"
import { matchesPick, type RegionPick } from "@/features/servers/regions"

/** As RoValra's local fallback: a few pages of the fullest servers. */
const MAX_PAGES = 3
const PAGE_SIZE = 100
/** Each lookup is a join request, so a search stops after this many. */
const MAX_LOOKUPS = 90
/** The background lets this many lookups run at once anyway. */
const AT_ONCE = 3

export interface FoundServer {
	jobId: string
	location: ServerLocation
}

interface PublicServer {
	id: string
	playing: number
	maxPlayers: number
}

const isPublicServer = (value: unknown): value is PublicServer => {
	const server = value as Record<string, unknown> | null
	return (
		typeof server?.id === "string" &&
		typeof server.playing === "number" &&
		typeof server.maxPlayers === "number"
	)
}

const lookUp = (placeId: number, jobId: string) =>
	new Promise<ServerDetails>((resolve) => getServerDetails(placeId, jobId, resolve))

const serversPage = async (placeId: number, cursor: string) => {
	const json = await getJson(
		`https://games.roblox.com/v1/games/${placeId}/servers/Public?sortOrder=Desc&excludeFullGames=true&limit=${PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}`,
	)
	const servers = Array.isArray(json?.data) ? json.data.filter(isPublicServer) : null

	return servers
		? {
				servers: (servers as PublicServer[]).filter((server) => server.playing < server.maxPlayers),
				cursor: typeof json.nextPageCursor === "string" ? json.nextPageCursor : null,
			}
		: null
}

/** Null when no server in the region has room among the ones it could check. */
export const findServerInRegion = async (
	placeId: number,
	pick: RegionPick,
	signal: AbortSignal,
	onChecked: (checked: number) => void,
): Promise<FoundServer | null> => {
	let cursor = ""
	let checked = 0

	for (let page = 0; page < MAX_PAGES && !signal.aborted; page++) {
		const answer = await serversPage(placeId, cursor)

		if (!answer || signal.aborted) {
			return null
		}

		const unknown: string[] = []

		// Servers looked up in the last hour cost nothing.
		for (const server of answer.servers) {
			const cached = getCachedServerDetails(server.id)

			if (cached?.location && matchesPick(cached.location, pick)) {
				return { jobId: server.id, location: cached.location }
			}

			if (!cached) {
				unknown.push(server.id)
			}
		}

		// An object, as TypeScript doesn't see the workers set it.
		const result: { found: FoundServer | null } = { found: null }

		const worker = async () => {
			while (!result.found && !signal.aborted && unknown.length && checked < MAX_LOOKUPS) {
				const jobId = unknown.shift()!
				checked++
				const details = await lookUp(placeId, jobId)
				onChecked(checked)

				if (details.location && matchesPick(details.location, pick)) {
					result.found ??= { jobId, location: details.location }
				}
			}
		}

		await Promise.all(Array.from({ length: AT_ONCE }, worker))

		if (result.found || checked >= MAX_LOOKUPS || !answer.cursor) {
			return signal.aborted ? null : result.found
		}

		cursor = answer.cursor
	}

	return null
}
