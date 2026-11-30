import { isRecord, listOf, num, str } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const THUMBNAILS = "https://thumbnails.roblox.com/v1"

/** Each kind of thumbnail and the query key its ids go in. */
export const THUMBNAIL_KINDS = {
	"users/avatar-headshot": "userIds",
	"users/avatar": "userIds",
	"users/avatar-bust": "userIds",
	"users/outfits": "userOutfitIds",
	"groups/icons": "groupIds",
	"games/icons": "universeIds",
	"places/gameicons": "placeIds",
	assets: "assetIds",
	"badges/icons": "badgeIds",
	"bundles/thumbnails": "bundleIds",
	"game-passes": "gamePassIds",
	"developer-products/icons": "developerProductIds",
} as const

export type ThumbnailKind = keyof typeof THUMBNAIL_KINDS

/** What the batch endpoint calls the kinds it makes. */
export const BATCH_TYPES = {
	"users/avatar-headshot": "AvatarHeadShot",
	"users/avatar": "Avatar",
	"users/avatar-bust": "AvatarBust",
	"users/outfits": "Outfit",
	"groups/icons": "GroupIcon",
	"games/icons": "GameIcon",
	"places/gameicons": "PlaceIcon",
	assets: "Asset",
	"badges/icons": "BadgeIcon",
	"bundles/thumbnails": "BundleThumbnail",
	"game-passes": "GamePass",
} as const satisfies Partial<Record<ThumbnailKind, string>>

export type BatchThumbnailType = (typeof BATCH_TYPES)[keyof typeof BATCH_TYPES]

export type ThumbnailSize = `${number}x${number}`

export type ThumbnailFormat = "Png" | "Webp" | "Jpeg"

/** state is "Completed" once imageUrl is ready; "Pending" means ask again soon. */
export interface Thumbnail {
	targetId: number
	state: string
	imageUrl: string | null
}

export interface BatchThumbnail extends Thumbnail {
	requestId: string
}

export interface BatchThumbnailRequest {
	requestId: string
	type: BatchThumbnailType
	targetId: number
	size: ThumbnailSize
	format?: ThumbnailFormat
	isCircular?: boolean
	token?: string
}

const readThumbnail = (json: unknown): Thumbnail | null => {
	if (!isRecord(json)) {
		return null
	}

	const targetId = num(json["targetId"])

	return targetId === null
		? null
		: { targetId, state: str(json["state"]) ?? "", imageUrl: str(json["imageUrl"]) || null }
}

export interface GameThumbnails {
	universeId: number
	thumbnails: Thumbnail[]
}

const readGameThumbnails = (json: unknown): GameThumbnails | null => {
	const universeId = isRecord(json) ? num(json["universeId"]) : null
	return universeId === null
		? null
		: { universeId, thumbnails: listOf(json, "thumbnails", readThumbnail) ?? [] }
}

export const thumbnails = {
	/** At most BATCH.thumbnails ids at once. */
	of: defineEndpoint({
		url: (p: {
			kind: ThumbnailKind
			ids: readonly number[]
			size: ThumbnailSize
			format?: ThumbnailFormat
			isCircular?: boolean
		}) => `${THUMBNAILS}/${p.kind}`,
		query: (p) => ({
			[THUMBNAIL_KINDS[p.kind]]: p.ids.join(","),
			size: p.size,
			format: p.format ?? "Png",
			isCircular: p.isCircular,
		}),
		parse: (json) => listOf(json, "data", readThumbnail),
	}),

	/** Several kinds at once; read-only despite the POST. */
	batch: defineEndpoint({
		method: "POST",
		write: false,
		// Sent without a token before the client existed; kept so, as CORS may refuse the header.
		csrf: false,
		url: () => `${THUMBNAILS}/batch`,
		body: (p: { requests: readonly BatchThumbnailRequest[] }) => p.requests,
		parse: (json) =>
			listOf(json, "data", (item) => {
				const thumb = readThumbnail(item)
				const requestId = isRecord(item) ? str(item["requestId"]) : null
				return thumb && requestId !== null ? { ...thumb, requestId } : null
			}),
	}),

	/** Each game's screenshots, in its own order; at most BATCH.thumbnails games at once. */
	gameThumbnails: defineEndpoint({
		url: () => `${THUMBNAILS}/games/multiget/thumbnails`,
		query: (p: { universeIds: readonly number[]; size: ThumbnailSize; countPerUniverse?: number }) => ({
			universeIds: p.universeIds.join(","),
			size: p.size,
			countPerUniverse: p.countPerUniverse ?? 1,
			defaults: true,
			format: "Png",
		}),
		parse: (json) => listOf(json, "data", readGameThumbnails),
	}),
}
