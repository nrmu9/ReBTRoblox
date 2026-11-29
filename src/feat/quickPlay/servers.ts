import { isId, isKey } from "@/core/pageInput"
import { getJson } from "@/core/util"
import { BATCH, chunks } from "@/rbx/requests"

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

export const parsePrivateServers = (json: any): ServerList => {
	const servers: PrivateServer[] = []

	for (const server of Array.isArray(json?.data) ? json.data : []) {
		const owner = server?.owner

		if (!isId(server?.vipServerId) || !isKey(server?.accessCode, 100) || !isId(owner?.id)) {
			continue
		}

		servers.push({
			vipServerId: server.vipServerId,
			accessCode: server.accessCode,
			name: typeof server.name === "string" ? server.name : "",
			ownerId: owner.id,
			ownerName: typeof owner.displayName === "string" ? owner.displayName : String(owner.name ?? ""),
			players: Array.isArray(server.players) ? server.players.length : 0,
			maxPlayers: Number.isSafeInteger(server.maxPlayers) ? server.maxPlayers : 0,
		})
	}

	return { servers, restricted: json?.gameJoinRestricted === true }
}

/** Your own servers stay listed after they lapse, but can't be joined until renewed. */
export const isActiveServer = (details: any): boolean =>
	details?.active === true && details?.subscription?.expired !== true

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

const headshots = new Map<number, string>()

export const getHeadshots = async (userIds: number[]): Promise<Map<number, string>> => {
	const missing = [...new Set(userIds)].filter((id) => !headshots.has(id))

	for (const batch of chunks(missing, BATCH.thumbnails)) {
		const json = await getJson(
			`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${batch.join(",")}&size=${HEADSHOT_SIZE}&format=Webp&isCircular=true`,
		)

		for (const item of json?.data ?? []) {
			if (
				isId(item?.targetId) &&
				typeof item.imageUrl === "string" &&
				item.imageUrl.startsWith("https://")
			) {
				headshots.set(item.targetId, item.imageUrl)
			}
		}
	}

	return headshots
}
