import type { ServerJoinInfo } from "@/core/messages"

// Pure helpers the server list and What Am I Joining share: reading Roblox's
// join answers and game launches, and writing what they say. No browser APIs,
// so both the content script and the page world can use them.

const SECOND = 1e3
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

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
	const script = joinScript as Record<string, any> | null | undefined
	const address = script?.UdmuxEndpoints?.[0]?.Address ?? script?.MachineAddress
	return typeof address === "string" && address ? address : null
}

/** What a join answer's joinScript says about its server, or null if there is no joinScript. */
export const parseJoinInfo = (joinScript: unknown): ServerJoinInfo | null => {
	if (!joinScript || typeof joinScript !== "object") {
		return null
	}

	const script = joinScript as Record<string, unknown>
	const claimed = positiveInt(script.ServerClaimedTime)

	return {
		jobId: isGuid(script.GameId) ? script.GameId.toLowerCase() : null,
		placeId: positiveInt(script.PlaceId),
		dataCenterId: positiveInt(script.DataCenterId),
		placeVersion: positiveInt(script.PlaceVersion),
		startedAt: claimed,
		rccVersion: text(script.RccVersion),
		channel: text(script.ChannelName),
		privateServerOwnerId: positiveInt(script.PrivateServerOwnerID),
	}
}

/** How long a server has been up, as "2d 3h 4m", with seconds when asked. */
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

/** A server's frame rate as a share of full speed, and whether that is low. */
export const performanceOf = (fps: unknown): { percent: number; low: boolean } | null => {
	if (typeof fps !== "number" || !Number.isFinite(fps) || fps < 0) {
		return null
	}

	const percent = Math.min(100, Math.round((fps / SERVER_MAX_FPS) * 100))
	return { percent, low: percent < LOW_PERFORMANCE }
}

/** Why a server can't be joined, read from Roblox's join status and message. */
export type ServerBlock = "full" | "paid" | "private" | "ended" | "denied"

// Roblox's join statuses: 6 and 22 for a full server, 5 for one that has
// shut down, 12 for one you may not enter, whose message says why.
const STATUS_FULL = [6, 22]
const STATUS_ENDED = 5
const STATUS_DENIED = 12

export const serverBlock = (
	status: number | null | undefined,
	message?: string | null,
): ServerBlock | null => {
	if (status == null) {
		return null
	}

	if (STATUS_FULL.includes(status)) {
		return "full"
	}

	if (status === STATUS_ENDED) {
		return "ended"
	}

	if (status === STATUS_DENIED) {
		if (/purchase|paid access/i.test(message ?? "")) {
			return "paid"
		}

		return /private/i.test(message ?? "") ? "private" : "denied"
	}

	return null
}

export const SERVER_BLOCK_TEXT: Record<ServerBlock, string> = {
	full: "Server full",
	paid: "Buy the game to join",
	private: "Private server",
	ended: "Server has shut down",
	denied: "Can't join this server",
}

/** A game launch, read from the link Roblox's launcher opens the client with. */
export type Launch =
	| { kind: "server"; placeId: number; jobId: string }
	| { kind: "private"; placeId: number; accessCode: string | null; linkCode: string | null }
	| { kind: "follow"; userId: number }
	| { kind: "game"; placeId: number }

/**
 * Reads a launch from Roblox's protocol link, "roblox-player:1+launchmode:play+...
 * +placelauncherurl:<encoded url>+...". Null for anything but playing.
 */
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

/** Whether the server cards need each server looked up, which costs a join request per server. */
export const wantsServerLookups = (settings: ServerListSettings): boolean =>
	["region", "both", "combined"].includes(String(settings.showServerRegion)) ||
	(!!settings.serverList &&
		!!(
			settings.serverUptime ||
			settings.serverVersion ||
			settings.miscIndicators ||
			settings.serverAddress
		))
