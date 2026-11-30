import { api, orNull } from "@/api"
import { games, places, thumbnails, users, type ThumbType } from "@/api/cache"
import { getJson } from "@/core/util"
import { RobloxApi } from "@/rbx/RobloxApi"

export interface PlaceInfo {
	placeId: number
	universeId: number
	name: string
	description: string
	builder: string
	builderId: number
	hasVerifiedBadge: boolean
	isPlayable: boolean
	reasonProhibited: string | null
}

export interface Creator {
	id: number
	name: string
	type: "User" | "Group"
	hasVerifiedBadge: boolean
}

export interface GameInfo {
	creator: Creator | null
	playing: number | null
	visits: number | null
	favorites: number | null
	maxPlayers: number | null
	created: string | null
	updated: string | null
	genre: string | null
	subgenre: string | null
}

export interface Playability {
	status: string | null
	isPlayable: boolean
	displayText: string | null
}

export interface Maturity {
	label: string
	descriptors: string[]
}

const num = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null)

export const getPlaceInfo = async (placeId: number): Promise<PlaceInfo | null> => {
	const place = await places.get(placeId)

	if (!place?.universeId) {
		return null
	}

	return {
		placeId,
		universeId: place.universeId,
		name: place.name,
		description: place.description,
		builder: place.builder,
		builderId: place.builderId,
		hasVerifiedBadge: place.hasVerifiedBadge,
		isPlayable: place.isPlayable,
		reasonProhibited: str(place.reasonProhibited),
	}
}

export const getGameInfo = async (universeId: number): Promise<GameInfo | null> => {
	const game = await games.get(universeId)

	if (!game) {
		return null
	}

	const { creator } = game

	return {
		creator: creator
			? {
					id: creator.id,
					name: creator.name,
					type: creator.type === "Group" ? "Group" : "User",
					hasVerifiedBadge: creator.hasVerifiedBadge,
				}
			: null,
		playing: game.playing,
		visits: game.visits,
		favorites: game.favoritedCount,
		maxPlayers: game.maxPlayers || null,
		created: str(game.created),
		updated: str(game.updated),
		genre: str(game.genre),
		subgenre: str(game.subgenre),
	}
}

/** Place details don't say user or community: it's the user if that user id has that name. */
export const creatorFromPlace = async (place: PlaceInfo): Promise<Creator | null> => {
	if (!place.builderId) {
		return null
	}

	const user = await users.get(place.builderId)

	return {
		id: place.builderId,
		name: place.builder,
		type: user?.name === place.builder ? "User" : "Group",
		hasVerifiedBadge: place.hasVerifiedBadge,
	}
}

export const getPlayability = async (universeId: number): Promise<Playability | null> => {
	const json: any = await getJson(
		`https://games.roblox.com/v1/games/multiget-playability-status?universeIds=${universeId}`,
	)
	const entry = Array.isArray(json) ? json.find((x: any) => x?.universeId === universeId) : null

	return entry
		? {
				status: str(entry.playabilityStatus),
				isPlayable: entry.isPlayable === true,
				displayText: str(entry.unplayableDisplayText),
			}
		: null
}

export const getVotes = async (universeId: number): Promise<{ up: number; down: number } | null> => {
	const json: any = await getJson(`https://games.roblox.com/v1/games/votes?universeIds=${universeId}`)
	const entry = json?.data?.find((x: any) => x?.id === universeId)

	return entry ? { up: num(entry.upVotes) ?? 0, down: num(entry.downVotes) ?? 0 } : null
}

export const getMaturity = async (universeId: number): Promise<Maturity | null> => {
	const json: any = await orNull(api.games.ageRecommendation({ universeId }))
	const details = json?.ageRecommendationDetails
	const summary = details?.summary?.ageRecommendation
	const label = str(summary?.displayNameWithHeaderShort)

	if (!label || summary?.contentMaturity === "unrated") {
		return null
	}

	const descriptors: string[] = Array.isArray(details.descriptorUsages)
		? details.descriptorUsages
				.filter((usage: any) => usage?.contains !== false)
				.map((usage: any) => str(usage?.descriptor?.displayName))
				.filter((name: string | null): name is string => !!name)
		: []

	return { label, descriptors }
}

export const getThumbnails = async (universeId: number, count: number): Promise<string[]> => {
	const json: any = await RobloxApi.thumbnails.getGameThumbnails
		.batch(universeId, "768x432", count, true)
		.catch(() => null)
	const entry = json?.data?.find((x: any) => x?.universeId === universeId)

	return Array.isArray(entry?.thumbnails)
		? entry.thumbnails
				.map((thumb: any) => str(thumb?.imageUrl))
				.filter((url: string | null): url is string => !!url)
		: []
}

export interface Badge {
	id: number
	name: string
	description: string
	winRate: number
	wonYesterday: number
	wonEver: number
}

export const getBadges = async (universeId: number): Promise<Badge[]> => {
	const json: any = await getJson(
		`https://badges.roblox.com/v1/universes/${universeId}/badges?limit=100&sortOrder=Asc`,
	)

	return Array.isArray(json?.data)
		? json.data
				.filter((badge: any) => num(badge?.id) && badge.enabled !== false)
				.map((badge: any) => ({
					id: badge.id,
					name: str(badge.displayName) ?? str(badge.name) ?? "",
					description: str(badge.displayDescription) ?? str(badge.description) ?? "",
					winRate: num(badge.statistics?.winRatePercentage) ?? 0,
					wonYesterday: num(badge.statistics?.pastDayAwardedCount) ?? 0,
					wonEver: num(badge.statistics?.awardedCount) ?? 0,
				}))
		: []
}

export const getIcons = (type: ThumbType, ids: number[]): Promise<Map<number, string>> =>
	thumbnails.getMany(type, ids, "150x150")
