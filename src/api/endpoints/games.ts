import {
	arrayOf,
	asRecord,
	isId,
	isRecord,
	listOf,
	num,
	readPage,
	recordWithLists,
	str,
	withId,
} from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const GAMES = "https://games.roblox.com/v1"
const GAMES_V2 = "https://games.roblox.com/v2"

/** Roblox's game list filters: 1 is every game and 2 is public games only. */
export type AccessFilter = 1 | 2

export type ListOrder = "Asc" | "Desc"

export interface Playability {
	universeId: number
	isPlayable: boolean
	/** Such as "Playable" or "GuestProhibited". */
	playabilityStatus: string | null
	unplayableDisplayText: string | null
}

const readPlayability = (json: unknown): Playability | null =>
	isRecord(json) && isId(json["universeId"])
		? {
				universeId: json["universeId"],
				isPlayable: json["isPlayable"] === true,
				playabilityStatus: str(json["playabilityStatus"]),
				unplayableDisplayText: str(json["unplayableDisplayText"]),
			}
		: null

export interface GameCreator {
	id: number
	name: string
	type: string
	hasVerifiedBadge: boolean
}

export interface GameDetails {
	/** The universe id. */
	id: number
	rootPlaceId: number
	name: string
	description: string
	playing: number | null
	visits: number | null
	favoritedCount: number | null
	maxPlayers: number | null
	price: number | null
	created: string
	updated: string
	creator: GameCreator | null
	genre: string
	subgenre: string
}

export interface GameVotes {
	id: number
	upVotes: number
	downVotes: number
}

export interface PlaceDetails {
	placeId: number
	universeId: number
	universeRootPlaceId: number
	name: string
	description: string
	builder: string
	builderId: number
	isPlayable: boolean
	reasonProhibited: string
	price: number
	imageToken: string
	url: string
	hasVerifiedBadge: boolean
}

const readCreator = (json: unknown): GameCreator | null =>
	isRecord(json) && isId(json["id"])
		? {
				id: json["id"],
				name: str(json["name"]) ?? "",
				type: str(json["type"]) ?? "",
				hasVerifiedBadge: json["hasVerifiedBadge"] === true,
			}
		: null

const readGame = (json: unknown): GameDetails | null =>
	isRecord(json) && isId(json["id"]) && typeof json["name"] === "string"
		? {
				id: json["id"],
				rootPlaceId: isId(json["rootPlaceId"]) ? json["rootPlaceId"] : 0,
				name: json["name"],
				description: str(json["description"]) ?? "",
				playing: num(json["playing"]),
				visits: num(json["visits"]),
				favoritedCount: num(json["favoritedCount"]),
				maxPlayers: num(json["maxPlayers"]),
				price: num(json["price"]),
				created: str(json["created"]) ?? "",
				updated: str(json["updated"]) ?? "",
				creator: readCreator(json["creator"]),
				genre: str(json["genre_l1"]) ?? "",
				subgenre: str(json["genre_l2"]) ?? "",
			}
		: null

const readVotes = (json: unknown): GameVotes | null =>
	isRecord(json) &&
	isId(json["id"]) &&
	Number.isSafeInteger(json["upVotes"]) &&
	Number.isSafeInteger(json["downVotes"])
		? { id: json["id"], upVotes: json["upVotes"] as number, downVotes: json["downVotes"] as number }
		: null

const readPlace = (json: unknown): PlaceDetails | null =>
	isRecord(json) && isId(json["placeId"])
		? {
				placeId: json["placeId"],
				universeId: num(json["universeId"]) ?? 0,
				universeRootPlaceId: num(json["universeRootPlaceId"]) ?? 0,
				name: str(json["name"]) ?? "",
				description: str(json["description"]) ?? "",
				builder: str(json["builder"]) ?? "",
				builderId: num(json["builderId"]) ?? 0,
				isPlayable: json["isPlayable"] === true,
				reasonProhibited: str(json["reasonProhibited"]) ?? "",
				price: num(json["price"]) ?? 0,
				imageToken: str(json["imageToken"]) ?? "",
				url: str(json["url"]) ?? "",
				hasVerifiedBadge: json["hasVerifiedBadge"] === true,
			}
		: null

export const games = {
	/** At most BATCH.games at once. A lone universe can come back blank, so ask with another. */
	details: defineEndpoint({
		url: () => `${GAMES}/games`,
		query: (p: { universeIds: readonly number[] }) => ({ universeIds: p.universeIds.join(",") }),
		parse: (json) => listOf(json, "data", readGame),
	}),

	votes: defineEndpoint({
		url: () => `${GAMES}/games/votes`,
		query: (p: { universeIds: readonly number[] }) => ({ universeIds: p.universeIds.join(",") }),
		parse: (json) => listOf(json, "data", readVotes),
	}),

	/** The maturity label and what earned it. */
	ageRecommendation: defineEndpoint({
		method: "POST",
		write: false,
		// CORS may refuse the CSRF header on this host.
		csrf: false,
		url: () =>
			"https://apis.roblox.com/experience-guidelines-api/experience-guidelines/get-age-recommendation",
		body: (p: { universeId: number }) => ({ universeId: p.universeId }),
		parse: (json) => (isRecord(json) ? json : null),
	}),

	/** At most BATCH.games at once. */
	placeDetails: defineEndpoint({
		url: () => `${GAMES}/games/multiget-place-details`,
		query: (p: { placeIds: readonly number[] }) => ({ placeIds: p.placeIds }),
		parse: (json) => arrayOf(json, readPlace),
	}),

	playability: defineEndpoint({
		url: () => `${GAMES}/games/multiget-playability-status`,
		query: (p: { universeIds: readonly number[] }) => ({ universeIds: p.universeIds.join(",") }),
		parse: (json) => arrayOf(json, readPlayability),
	}),

	/** "games" is the older list. */
	ofGroup: defineEndpoint({
		url: (p: {
			groupId: number
			list?: "games" | "gamesV2"
			accessFilter: AccessFilter
			limit: number
			cursor?: string
		}) => `${GAMES_V2}/groups/${p.groupId}/${p.list ?? "gamesV2"}`,
		query: (p) => ({
			accessFilter: p.accessFilter,
			limit: p.limit,
			sortOrder: "Desc",
			cursor: p.cursor || null,
		}),
		parse: (json) => readPage(json, withId()),
	}),

	ofUser: defineEndpoint({
		url: (p: {
			userId: number
			accessFilter?: AccessFilter
			limit: number
			sortOrder?: ListOrder
			cursor?: string
		}) => `${GAMES_V2}/users/${p.userId}/games`,
		query: (p) => ({
			accessFilter: p.accessFilter,
			limit: p.limit,
			sortOrder: p.sortOrder,
			cursor: p.cursor,
		}),
		parse: (json) => readPage(json, withId()),
	}),

	favorites: defineEndpoint({
		url: (p: { userId: number; limit: number; sortOrder?: ListOrder; cursor?: string }) =>
			`${GAMES_V2}/users/${p.userId}/favorite/games`,
		query: (p) => ({ limit: p.limit, sortOrder: p.sortOrder, cursor: p.cursor }),
		parse: (json) => readPage(json, withId()),
	}),

	servers: defineEndpoint({
		url: (p: {
			placeId: number
			sortOrder: ListOrder
			excludeFullGames: boolean
			limit: number
			cursor?: string
		}) => `${GAMES}/games/${p.placeId}/servers/Public`,
		query: (p) => ({
			sortOrder: p.sortOrder,
			excludeFullGames: p.excludeFullGames,
			limit: p.limit,
			cursor: p.cursor,
		}),
		parse: (json) => readPage(json, asRecord),
	}),

	/** Private servers the signed-in user can see, with whether joining each is restricted. */
	privateServers: defineEndpoint({
		url: (p: { placeId: number; limit: number }) => `${GAMES}/games/${p.placeId}/private-servers`,
		query: (p) => ({ limit: p.limit, sortOrder: "Desc", excludeFullGames: false }),
		parse: (json) => recordWithLists(json, "data"),
	}),
}
