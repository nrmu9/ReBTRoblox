import { arrayOf, isId, isRecord, listOf, num, str } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const GAMES = "https://games.roblox.com/v1"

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

	/** The maturity label and what earned it; read-only despite the POST. */
	ageRecommendation: defineEndpoint({
		method: "POST",
		write: false,
		// Sent without a token before the client existed; kept so, as CORS may refuse the header.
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
}
