import {
	arrayOf,
	asId,
	asInt,
	bool,
	creatorType,
	isId,
	isRecord,
	lengthOf,
	list,
	listOf,
	num,
	opt,
	readPage,
	shape,
	str,
	type Read,
} from "@/api/check"
import { isKey } from "@/platform/pageInput"
import {
	asPlaceId,
	asUniverseId,
	asUserId,
	type GroupId,
	type PlaceId,
	toPlaceId,
	toUniverseId,
	type UniverseId,
	type UserId,
} from "@/api/ids"
import { defineEndpoint } from "@/api/endpoint"
import type { AccessFilter } from "@/api/enums"

const GAMES = "https://games.roblox.com/v1"
const GAMES_V2 = "https://games.roblox.com/v2"

export type { AccessFilter }

/** An experience as a creator's or a user's favorites list has it. */
export const readListedGame = shape({
	/** The universe id. */
	id: asUniverseId,
	name: opt(str, ""),
	description: opt(str, ""),
	creator: opt(shape({ id: asId, type: opt(creatorType, null), name: opt(str, "") }), null),
	rootPlace: opt(shape({ id: asPlaceId }), null),
	/** ISO date. */
	created: opt(str, ""),
	updated: opt(str, ""),
	placeVisits: opt(asInt, 0),
})

export type ListedGame = Read<typeof readListedGame>

const readAgeRecommendation = shape({
	ageRecommendationDetails: opt(
		shape({
			summary: opt(
				shape({
					ageRecommendation: opt(
						shape({ displayNameWithHeaderShort: opt(str, ""), contentMaturity: opt(str, "") }),
					),
				}),
			),
			descriptorUsages: opt(
				list(shape({ contains: opt(bool), descriptor: opt(shape({ displayName: opt(str, "") })) })),
				[],
			),
		}),
	),
})

const readPublicServer = shape({
	/** The job id. */
	id: str,
	playing: num,
	maxPlayers: num,
	ping: opt(num),
})

export type PublicServer = Read<typeof readPublicServer>

const accessCode = (value: unknown): string | null => (isKey(value, 100) ? value : null)

const readPrivateServer = shape({
	vipServerId: asId,
	accessCode,
	name: opt(str, ""),
	owner: shape({ id: asUserId, name: opt(str, ""), displayName: opt(str) }),
	/** How many are in it now. */
	players: opt(lengthOf, 0),
	maxPlayers: opt(asInt, 0),
})

const readPrivateServers = shape({
	data: list(readPrivateServer),
	/** Set when Roblox blocks this account from private servers, such as by parental controls. */
	gameJoinRestricted: opt(bool, false),
})

export type PrivateServers = Read<typeof readPrivateServers>

export type ListOrder = "Asc" | "Desc"

export interface Playability {
	universeId: UniverseId
	isPlayable: boolean
	/** Such as "Playable" or "GuestProhibited". */
	playabilityStatus: string | null
	unplayableDisplayText: string | null
}

const readPlayability = (json: unknown): Playability | null =>
	isRecord(json) && isId(json["universeId"])
		? {
				universeId: toUniverseId(json["universeId"]),
				isPlayable: json["isPlayable"] === true,
				playabilityStatus: str(json["playabilityStatus"]),
				unplayableDisplayText: str(json["unplayableDisplayText"]),
			}
		: null

export interface GameDetails {
	/** The universe id. */
	id: UniverseId
	rootPlaceId: PlaceId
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

export interface PlaceDetails {
	placeId: PlaceId
	universeId: UniverseId
	universeRootPlaceId: PlaceId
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

const readCreator = shape({
	id: asId,
	name: opt(str, ""),
	type: opt(creatorType, null),
	hasVerifiedBadge: opt(bool, false),
})

export type GameCreator = Read<typeof readCreator>

const readGame = (json: unknown): GameDetails | null =>
	isRecord(json) && isId(json["id"]) && typeof json["name"] === "string"
		? {
				id: toUniverseId(json["id"]),
				rootPlaceId: toPlaceId(isId(json["rootPlaceId"]) ? json["rootPlaceId"] : 0),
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

const readVotes = shape({ id: asUniverseId, upVotes: asInt, downVotes: asInt })

export type GameVotes = Read<typeof readVotes>

const readPlace = (json: unknown): PlaceDetails | null =>
	isRecord(json) && isId(json["placeId"])
		? {
				placeId: toPlaceId(json["placeId"]),
				universeId: toUniverseId(num(json["universeId"]) ?? 0),
				universeRootPlaceId: toPlaceId(num(json["universeRootPlaceId"]) ?? 0),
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
		query: (p: { universeIds: readonly UniverseId[] }) => ({ universeIds: p.universeIds.join(",") }),
		parse: (json) => listOf(json, "data", readGame),
	}),

	votes: defineEndpoint({
		url: () => `${GAMES}/games/votes`,
		query: (p: { universeIds: readonly UniverseId[] }) => ({ universeIds: p.universeIds.join(",") }),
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
		body: (p: { universeId: UniverseId }) => ({ universeId: p.universeId }),
		parse: readAgeRecommendation,
	}),

	/** At most BATCH.games at once. */
	placeDetails: defineEndpoint({
		url: () => `${GAMES}/games/multiget-place-details`,
		query: (p: { placeIds: readonly PlaceId[] }) => ({ placeIds: p.placeIds }),
		parse: (json) => arrayOf(json, readPlace),
	}),

	playability: defineEndpoint({
		url: () => `${GAMES}/games/multiget-playability-status`,
		query: (p: { universeIds: readonly UniverseId[] }) => ({ universeIds: p.universeIds.join(",") }),
		parse: (json) => arrayOf(json, readPlayability),
	}),

	/** "games" is the older list. */
	ofGroup: defineEndpoint({
		url: (p: {
			groupId: GroupId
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
		parse: (json) => readPage(json, readListedGame),
	}),

	ofUser: defineEndpoint({
		url: (p: {
			userId: UserId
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
		parse: (json) => readPage(json, readListedGame),
	}),

	favorites: defineEndpoint({
		url: (p: { userId: UserId; limit: number; sortOrder?: ListOrder; cursor?: string }) =>
			`${GAMES_V2}/users/${p.userId}/favorite/games`,
		query: (p) => ({ limit: p.limit, sortOrder: p.sortOrder, cursor: p.cursor }),
		parse: (json) => readPage(json, readListedGame),
	}),

	servers: defineEndpoint({
		url: (p: {
			placeId: PlaceId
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
		parse: (json) => readPage(json, readPublicServer),
	}),

	/** Private servers the signed-in user can see, with whether joining each is restricted. */
	privateServers: defineEndpoint({
		url: (p: { placeId: PlaceId; limit: number }) => `${GAMES}/games/${p.placeId}/private-servers`,
		query: (p) => ({ limit: p.limit, sortOrder: "Desc", excludeFullGames: false }),
		parse: readPrivateServers,
	}),
}
