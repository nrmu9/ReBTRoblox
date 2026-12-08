import type { PlaceId } from "@/api/ids"
import { thumbnails } from "@/api/cache"
import type { PrivateServers } from "@/api/endpoints/games"
import { api, orNull } from "@/api"
import { getVipServer } from "@/features/servers/vipServers"
import { MINUTE } from "@/util/time"

export interface PrivateServer {
	vipServerId: number
	accessCode: string
	name: string
	ownerId: number
	ownerName: string
	players: number
	maxPlayers: number
}

export interface ServerList {
	servers: PrivateServer[]
	/** Set when Roblox blocks this account from private servers, such as by parental controls. */
	restricted: boolean
}

/** One page is enough for a menu. The game page lists the rest. */
const PAGE_SIZE = 100

/** Reopening the menu within this time reuses the list. */
const KEEP_MS = MINUTE

const HEADSHOT_SIZE = "48x48"

export const parsePrivateServers = (json: PrivateServers): ServerList => ({
	servers: json.data.map((server) => ({
		vipServerId: server.vipServerId,
		accessCode: server.accessCode,
		name: server.name,
		ownerId: server.owner.id,
		ownerName: server.owner.displayName ?? server.owner.name,
		players: server.players,
		maxPlayers: server.maxPlayers,
	})),
	restricted: json.gameJoinRestricted,
})

const lists = new Map<number, { at: number; list: Promise<ServerList | null> }>()

const loadList = async (placeId: PlaceId, myId: number): Promise<ServerList | null> => {
	const json = await orNull(api.games.privateServers({ placeId, limit: PAGE_SIZE }))

	if (!json) {
		return null
	}

	const list = parsePrivateServers(json)
	const own = list.servers.filter((server) => server.ownerId === myId)

	// Lapsed own servers stay listed but can't be joined.
	if (own.length) {
		const details = await Promise.all(own.map((server) => getVipServer(server.vipServerId)))
		const lapsed = new Set(own.filter((_, index) => details[index]?.usable === false))
		list.servers = list.servers.filter((server) => !lapsed.has(server))
	}

	return list
}

export const getPrivateServers = (placeId: PlaceId, myId: number): Promise<ServerList | null> => {
	const kept = lists.get(placeId)

	if (kept && Date.now() - kept.at < KEEP_MS) {
		return kept.list
	}

	const list = loadList(placeId, myId)
	lists.set(placeId, { at: Date.now(), list })
	void list.then((answer) => !answer && lists.delete(placeId))
	return list
}

export const getHeadshots = (userIds: number[]): Promise<Map<number, string>> =>
	thumbnails.getMany("AvatarHeadShot", userIds, HEADSHOT_SIZE, {
		format: "Webp",
		circular: true,
		placeholders: true,
	})
