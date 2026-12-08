import type { ServerDetails, ServerLocation } from "@/platform/messages"
import { api, orNull } from "@/api"
import { must } from "@/util"
import { isRecord } from "@/api/check"
import { getCachedServerDetails, getServerDetails } from "@/features/servers/serverDetails"
import { matchesPick, type RegionPick } from "@/features/servers/regions"

/** Matches RoValra's local fallback of a few pages of the fullest servers. */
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

const isPublicServer = (value: unknown): value is PublicServer =>
	isRecord(value) &&
	typeof value["id"] === "string" &&
	typeof value["playing"] === "number" &&
	typeof value["maxPlayers"] === "number"

/** Null once stopped. The background lookup runs on and caches its answer for later. */
const lookUp = (placeId: number, jobId: string, signal: AbortSignal) =>
	new Promise<ServerDetails | null>((resolve) => {
		const stop = () => resolve(null)
		signal.addEventListener("abort", stop, { once: true })
		getServerDetails(placeId, jobId, (details) => {
			signal.removeEventListener("abort", stop)
			resolve(details)
		})
	})

const serversPage = async (placeId: number, cursor: string, signal: AbortSignal) => {
	const page = await orNull(
		api.games.servers(
			{ placeId, sortOrder: "Desc", excludeFullGames: true, limit: PAGE_SIZE, cursor },
			{ signal },
		),
	)

	const listed: readonly unknown[] = page?.items ?? []

	return page
		? {
				servers: listed.filter(isPublicServer).filter((server) => server.playing < server.maxPlayers),
				cursor: page.next || null,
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
		const answer = await serversPage(placeId, cursor, signal)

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

		// An object because TypeScript doesn't see the workers set it.
		const result: { found: FoundServer | null } = { found: null }

		const worker = async () => {
			while (!result.found && !signal.aborted && unknown.length && checked < MAX_LOOKUPS) {
				const jobId = must(unknown.shift(), "job id")
				checked++
				const details = await lookUp(placeId, jobId, signal)

				if (!details || signal.aborted) {
					return
				}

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
