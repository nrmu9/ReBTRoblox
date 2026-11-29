import { BATCH, inBatches, postJson } from "@/rbx/requests"
import { getJson } from "@/core/util"
import { RobloxApi } from "@/rbx/RobloxApi"

// What the private game page shows, from the APIs that still answer for a
// place Roblox won't show: its place details, the game's details, playability,
// votes and maturity. Each is null when Roblox doesn't answer.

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
	const json: unknown = await RobloxApi.games.getPlaceDetails.batch(placeId).catch(() => null)
	const place: any = Array.isArray(json) ? json.find((x: any) => x?.placeId === placeId) : null
	const universeId = num(place?.universeId)

	if (!place || !universeId) {
		return null
	}

	return {
		placeId,
		universeId,
		name: str(place.name) ?? "",
		description: typeof place.description === "string" ? place.description : "",
		builder: str(place.builder) ?? "",
		builderId: num(place.builderId) ?? 0,
		hasVerifiedBadge: place.hasVerifiedBadge === true,
		isPlayable: place.isPlayable === true,
		reasonProhibited: str(place.reasonProhibited),
	}
}

export const getGameInfo = async (universeId: number): Promise<GameInfo | null> => {
	const json: any = await RobloxApi.games.getGameDetails.batch(universeId).catch(() => null)
	const game = json?.data?.find((x: any) => x?.id === universeId)

	if (!game) {
		return null
	}

	const creatorId = num(game.creator?.id)

	return {
		creator: creatorId
			? {
					id: creatorId,
					name: str(game.creator.name) ?? "",
					type: game.creator.type === "Group" ? "Group" : "User",
					hasVerifiedBadge: game.creator.hasVerifiedBadge === true,
				}
			: null,
		playing: num(game.playing),
		visits: num(game.visits),
		favorites: num(game.favoritedCount),
		maxPlayers: num(game.maxPlayers) || null,
		created: str(game.created),
		updated: str(game.updated),
		genre: str(game.genre_l1),
		subgenre: str(game.genre_l2),
	}
}

/**
 * A place's creator when the games API leaves the game out, from its place
 * details. Those don't say whether it's a user or a community: it's the user
 * if the user with that id has that name.
 */
export const creatorFromPlace = async (place: PlaceInfo): Promise<Creator | null> => {
	if (!place.builderId) {
		return null
	}

	const user: any = await getJson(`https://users.roblox.com/v1/users/${place.builderId}`)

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

const AGE_RECOMMENDATION =
	"https://apis.roblox.com/experience-guidelines-api/experience-guidelines/get-age-recommendation"

/** The maturity label Roblox's game page shows, unless the game was never rated. */
export const getMaturity = async (universeId: number): Promise<Maturity | null> => {
	// A lookup, though a POST: it changes nothing.
	const json: any = await postJson(AGE_RECOMMENDATION, { universeId })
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

/** The game's thumbnails, in Roblox's order, as image addresses. */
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

/** The game's badges, oldest first as Roblox's page has them, up to a hundred. */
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

/** Image addresses by target id, from one of the thumbnails endpoints that take a list of ids. */
export const getIcons = async (
	endpoint: string,
	param: string,
	ids: number[],
): Promise<Map<number, string>> => {
	const thumbs = await inBatches(ids, BATCH.thumbnails, async (batch) => {
		const json: any = await getJson(
			`https://thumbnails.roblox.com/v1/${endpoint}?${param}=${batch.join(",")}&size=150x150&format=Png`,
		)
		return Array.isArray(json?.data) ? json.data : null
	})

	const icons = new Map<number, string>()

	for (const thumb of thumbs as any[]) {
		const url = str(thumb?.imageUrl)
		if (url && num(thumb?.targetId)) {
			icons.set(thumb.targetId, url)
		}
	}

	return icons
}
