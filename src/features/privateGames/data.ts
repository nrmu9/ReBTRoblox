import { api, orNull } from "@/api"
import { gameShots, games, places, thumbnails, users, type ThumbType } from "@/api/cache"
import { field } from "@/api/check"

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

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export const getPlayability = async (universeId: number): Promise<Playability | null> => {
	const found = await orNull(api.games.playability({ universeIds: [universeId] }))
	const entry = found?.find((item) => item.universeId === universeId)

	return entry
		? {
				status: entry.playabilityStatus || null,
				isPlayable: entry.isPlayable,
				displayText: entry.unplayableDisplayText || null,
			}
		: null
}

export const getVotes = async (universeId: number): Promise<{ up: number; down: number } | null> => {
	const found = await orNull(api.games.votes({ universeIds: [universeId] }))
	const entry = found?.find((item) => item.id === universeId)

	return entry ? { up: entry.upVotes, down: entry.downVotes } : null
}

export const getMaturity = async (universeId: number): Promise<Maturity | null> => {
	const json = await orNull(api.games.ageRecommendation({ universeId }))
	const details = field(json, "ageRecommendationDetails")
	const summary = field(details, "summary", "ageRecommendation")
	const label = str(field(summary, "displayNameWithHeaderShort"))

	if (!label || field(summary, "contentMaturity") === "unrated") {
		return null
	}

	const descriptors = asList(field(details, "descriptorUsages"))
		.filter((usage) => field(usage, "contains") !== false)
		.map((usage) => str(field(usage, "descriptor", "displayName")))
		.filter((name): name is string => !!name)

	return { label, descriptors }
}

export const getThumbnails = async (universeId: number, count: number): Promise<string[]> => {
	const shots = await gameShots(universeId, "768x432", count)
	return (shots?.thumbnails ?? []).flatMap((thumb) => (thumb.imageUrl ? [thumb.imageUrl] : []))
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
	const page = await orNull(api.badges.ofUniverse({ universeId, limit: 100, sortOrder: "Asc" }))

	return (page?.items ?? []).flatMap((badge): Badge[] => {
		const id = num(field(badge, "id"))

		return id && field(badge, "enabled") !== false
			? [
					{
						id,
						name: str(field(badge, "displayName")) ?? str(field(badge, "name")) ?? "",
						description:
							str(field(badge, "displayDescription")) ?? str(field(badge, "description")) ?? "",
						winRate: num(field(badge, "statistics", "winRatePercentage")) ?? 0,
						wonYesterday: num(field(badge, "statistics", "pastDayAwardedCount")) ?? 0,
						wonEver: num(field(badge, "statistics", "awardedCount")) ?? 0,
					},
				]
			: []
	})
}

export const getIcons = (type: ThumbType, ids: number[]): Promise<Map<number, string>> =>
	thumbnails.getMany(type, ids, "150x150")
