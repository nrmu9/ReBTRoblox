import { isOneOf, isRecord } from "@/platform/pageInput"
import type { ServerDetails, ServerJoinInfo, ServerLocation } from "@/platform/messages"
import { DAY, HOUR, MINUTE, SECOND } from "@/util/time"
import { FULL_STATUSES, JoinStatus } from "@/api/enums"
import { assertNever } from "@/util/never"

// No browser APIs, so both the content script and the page world can use them.

/** Roblox servers run at most this many frames a second. */
export const SERVER_MAX_FPS = 60

/** Below this share of full speed a server reads as struggling. */
const LOW_PERFORMANCE = 50

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const isGuid = (value: unknown): value is string => typeof value === "string" && GUID.test(value)

const positiveInt = (value: unknown): number | null => {
	const number = typeof value === "string" && value.trim() ? Number(value) : value
	return typeof number === "number" && Number.isSafeInteger(number) && number > 0 ? number : null
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null)

/** The address Roblox's client would connect to, from a join answer's joinScript. */
export const joinAddress = (joinScript: unknown): string | null => {
	const script = isRecord(joinScript) ? joinScript : {}
	const endpoints = script["UdmuxEndpoints"]
	const endpoint = Array.isArray(endpoints) ? endpoints[0] : null
	const address = (isRecord(endpoint) ? endpoint["Address"] : undefined) ?? script["MachineAddress"]
	return typeof address === "string" && address ? address : null
}

export const parseJoinInfo = (joinScript: unknown): ServerJoinInfo | null => {
	if (!isRecord(joinScript)) {
		return null
	}

	const script = joinScript
	const claimed = positiveInt(script["ServerClaimedTime"])

	return {
		jobId: isGuid(script["GameId"]) ? script["GameId"].toLowerCase() : null,
		placeId: positiveInt(script["PlaceId"]),
		dataCenterId: positiveInt(script["DataCenterId"]),
		placeVersion: positiveInt(script["PlaceVersion"]),
		startedAt: claimed,
		rccVersion: text(script["RccVersion"]),
		channel: text(script["ChannelName"]),
		privateServerOwnerId: positiveInt(script["PrivateServerOwnerID"]),
	}
}

/** As "2d 3h 4m". */
export const formatUptime = (ms: number, withSeconds = false): string => {
	const total = Math.max(0, ms)
	const parts: string[] = []
	const days = Math.floor(total / DAY)
	const hours = Math.floor((total % DAY) / HOUR)
	const minutes = Math.floor((total % HOUR) / MINUTE)
	const seconds = Math.floor((total % MINUTE) / SECOND)

	if (days) {
		parts.push(`${days}d`)
	}
	if (days || hours) {
		parts.push(`${hours}h`)
	}

	if (withSeconds) {
		if (parts.length || minutes) {
			parts.push(`${minutes}m`)
		}
		parts.push(`${seconds}s`)
	} else if (parts.length || minutes) {
		parts.push(`${minutes}m`)
	} else {
		return "<1m"
	}

	return parts.join(" ")
}

export const performanceOf = (fps: unknown): { percent: number; low: boolean } | null => {
	if (typeof fps !== "number" || !Number.isFinite(fps) || fps < 0) {
		return null
	}

	const percent = Math.min(100, Math.round((fps / SERVER_MAX_FPS) * 100))
	return { percent, low: percent < LOW_PERFORMANCE }
}

export type ServerBlock = "full" | "held" | "paid" | "private" | "ended" | "denied"

export const isFullStatus = (status: number | null | undefined): boolean => isOneOf(status, FULL_STATUSES)

// Some lookup tables suffix AWS data centers with " (AWS)".
const AWS = / \(AWS\)$/

export const countryName = (location: ServerLocation): string => location.country.name.replace(AWS, "")

export const isUnitedStates = (location: ServerLocation): boolean => countryName(location) === "United States"

/** Written the way the server cards write it, with states for the US. */
export const regionLabel = (location: ServerLocation | null | undefined): string =>
	location
		? `${location.city}, ${isUnitedStates(location) ? location.region?.code : location.country.code}`
		: ""

export const locationOf = (details: ServerDetails | null | undefined): ServerLocation | undefined =>
	details?.kind === "located" ? details.location : undefined

/** Only a server Roblox gave an address for has join info. */
export const joinInfoOf = (details: ServerDetails | null | undefined): ServerJoinInfo | undefined =>
	details && details.kind !== "refused" ? details.info : undefined

export const addressOf = (details: ServerDetails | null | undefined): string | undefined =>
	details && details.kind !== "refused" ? details.address : undefined

const refusalReason = (status: number | null): string => {
	switch (status) {
		// The card says it is full elsewhere. The region chip stays a region.
		case JoinStatus.Full:
		case JoinStatus.ServerFull:
			return "Unable to fetch server location: Server is full"
		case JoinStatus.Denied:
			return "Unable to fetch server location: You do not have access to this place"
		case null:
			return "Unable to fetch server location: Roblox did not answer"
		default:
			return `Unable to fetch server location: Unknown status ${status}`
	}
}

/** Why a server has no region, for the region chip's title. */
export const unlocatedReason = (details: Exclude<ServerDetails, { kind: "located" }>): string => {
	switch (details.kind) {
		case "unplaced":
			return `Unknown server address ${details.address}`
		case "refused":
			return refusalReason(details.status)
		default:
			return assertNever(details, "server details")
	}
}

export const serverBlock = (
	status: number | null | undefined,
	message?: string | null,
): ServerBlock | null => {
	if (status == null) {
		return null
	}

	if (isFullStatus(status)) {
		return "full"
	}

	if (status === JoinStatus.Ended) {
		return "ended"
	}

	if (status === JoinStatus.Denied) {
		if (/purchase|paid access/i.test(message ?? "")) {
			return "paid"
		}

		return /private/i.test(message ?? "") ? "private" : "denied"
	}

	return null
}

export const SERVER_BLOCK_TEXT: Record<ServerBlock, string> = {
	full: "Server full",
	held: "Full for now",
	paid: "Buy the game to join",
	private: "Private server",
	ended: "Server has shut down",
	denied: "Can't join this server",
}

/** Roblox can turn joins away below the max because it keeps slots for friends and players teleporting in. */
export const fullBlock = (players: number, max: number, refusedFull: boolean): "full" | "held" | null => {
	if (refusedFull) {
		return max > 0 && players < max ? "held" : "full"
	}

	return max > 0 && players >= max ? "full" : null
}

export type Launch =
	| { kind: "server"; placeId: number; jobId: string }
	| { kind: "private"; placeId: number; accessCode: string | null; linkCode: string | null }
	| { kind: "follow"; userId: number }
	| { kind: "game"; placeId: number }

/** From "roblox-player:1+launchmode:play+...+placelauncherurl:<encoded url>+...". */
export const parseLaunch = (link: string): Launch | null => {
	const pieces = link.split("+")

	if (!pieces.includes("launchmode:play")) {
		return null
	}

	const encoded = pieces
		.find((piece) => piece.startsWith("placelauncherurl:"))
		?.slice("placelauncherurl:".length)

	if (!encoded) {
		return null
	}

	let params: URLSearchParams

	try {
		params = new URL(decodeURIComponent(encoded)).searchParams
	} catch {
		return null
	}

	const get = (name: string) => {
		for (const [key, value] of params) {
			if (key.toLowerCase() === name.toLowerCase()) {
				return value
			}
		}

		return null
	}

	const request = get("request")
	const placeId = positiveInt(get("placeId"))
	const jobId = get("gameId")

	if (request === "RequestFollowUser") {
		const userId = positiveInt(get("userId"))
		return userId ? { kind: "follow", userId } : null
	}

	if (!placeId) {
		return null
	}

	if (request === "RequestPrivateGame") {
		const accessCode = get("accessCode")
		const linkCode = get("linkCode")

		return {
			kind: "private",
			placeId,
			accessCode: isGuid(accessCode) ? accessCode : null,
			linkCode: linkCode && /^\d+$/.test(linkCode) ? linkCode : null,
		}
	}

	if ((request === "RequestGameJob" || request === "RequestGame") && isGuid(jobId)) {
		return { kind: "server", placeId, jobId: jobId.toLowerCase() }
	}

	return request?.startsWith("Request") ? { kind: "game", placeId } : null
}

/** The game page settings the server list reads, as either world has them. */
export interface ServerListSettings {
	showServerRegion?: unknown
	serverList?: unknown
	serverUptime?: unknown
	serverVersion?: unknown
	miscIndicators?: unknown
	serverAddress?: unknown
}

/** Each server lookup costs a join request. */
export const wantsServerLookups = (settings: ServerListSettings): boolean =>
	["region", "both", "combined"].includes(String(settings.showServerRegion)) ||
	(!!settings.serverList &&
		!!(
			settings.serverUptime ||
			settings.serverVersion ||
			settings.miscIndicators ||
			settings.serverAddress
		))
