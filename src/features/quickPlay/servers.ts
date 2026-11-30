import { thumbnails } from "@/api/cache"
import { isKey } from "@/platform/pageInput"
import { field, isId, isRecord } from "@/api/check"
import { getJson } from "@/util"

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
	/** Roblox says this account can't join private servers, such as by parental controls. */
	restricted: boolean
}

/** One page is plenty for a menu; the game page lists the rest. */
const PAGE_SIZE = 100

/** Reopening the menu soon after shows the same list without asking again. */
const KEEP_MS = 60_000

const HEADSHOT_SIZE = "48x48"

export const parsePrivateServers = (json: unknown): ServerList => {
	const servers: PrivateServer[] = []
	const data = field(json, "data")

	for (const server of Array.isArray(data) ? data : []) {
		const vipServerId = field(server, "vipServerId")
		const accessCode = field(server, "accessCode")
		const ownerId = field(server, "owner", "id")

		if (!isRecord(server) || !isId(vipServerId) || !isKey(accessCode, 100) || !isId(ownerId)) {
			continue
		}

		const displayName = field(server, "owner", "displayName")
		const players = server["players"]
		const maxPlayers = server["maxPlayers"]

		servers.push({
			vipServerId,
			accessCode,
			name: typeof server["name"] === "string" ? server["name"] : "",
			ownerId,
			ownerName:
				typeof displayName === "string" ? displayName : String(field(server, "owner", "name") ?? ""),
			players: Array.isArray(players) ? players.length : 0,
			maxPlayers: Number.isSafeInteger(maxPlayers) ? (maxPlayers as number) : 0,
		})
	}

	return { servers, restricted: field(json, "gameJoinRestricted") === true }
}

/** Your own servers stay listed after they lapse, but can't be joined until renewed. */
export const isActiveServer = (details: unknown): boolean =>
	field(details, "active") === true && field(details, "subscription", "expired") !== true

const lists = new Map<number, { at: number; list: Promise<ServerList | null> }>()

const loadList = async (placeId: number, myId: number): Promise<ServerList | null> => {
	const json = await getJson(
		`https://games.roblox.com/v1/games/${placeId}/private-servers?limit=${PAGE_SIZE}&sortOrder=Desc&excludeFullGames=false`,
	)

	if (!json) {
		return null
	}

	const list = parsePrivateServers(json)
	const own = list.servers.filter((server) => server.ownerId === myId)

	if (own.length) {
		const active = await Promise.all(
			own.map(async (server) =>
				isActiveServer(
					await getJson(`https://games.roblox.com/v1/vip-servers/${server.vipServerId}`),
				),
			),
		)
		const lapsed = new Set(own.filter((_, index) => !active[index]))
		list.servers = list.servers.filter((server) => !lapsed.has(server))
	}

	return list
}

export const getPrivateServers = (placeId: number, myId: number): Promise<ServerList | null> => {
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
