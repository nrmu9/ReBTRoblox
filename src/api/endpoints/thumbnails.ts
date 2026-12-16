import { isRecord, listOf, num, str } from "@/api/check"
import { toUniverseId, type UniverseId } from "@/api/ids"
import { defineEndpoint } from "@/api/endpoint"
import { THUMBNAIL_STATES, ThumbnailState } from "@/api/enums"
import { isOneOf } from "@/platform/pageInput"

const THUMBNAILS = "https://thumbnails.roblox.com/v1"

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

/** The batch endpoint's name for each kind. */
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

/** imageUrl is ready once Completed. Pending means ask again soon. */
export interface Thumbnail {
	targetId: number
	/** A state Roblox adds later reads as Error. */
	state: ThumbnailState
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
	/** Only for AvatarHeadShot. */
	includeProfileFrame?: boolean
	token?: string
}

const readThumbnail = (json: unknown): Thumbnail | null => {
	if (!isRecord(json)) {
		return null
	}

	const targetId = num(json["targetId"])

	return targetId === null
		? null
		: {
				targetId,
				state: isOneOf(json["state"], THUMBNAIL_STATES) ? json["state"] : ThumbnailState.Error,
				imageUrl: str(json["imageUrl"]) || null,
			}
}

export interface GameThumbnails {
	universeId: UniverseId
	thumbnails: Thumbnail[]
}

const readGameThumbnails = (json: unknown): GameThumbnails | null => {
	const id = isRecord(json) ? num(json["universeId"]) : null
	return id === null
		? null
		: { universeId: toUniverseId(id), thumbnails: listOf(json, "thumbnails", readThumbnail) ?? [] }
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

	/** Several kinds at once. */
	batch: defineEndpoint({
		method: "POST",
		write: false,
		// CORS may refuse the CSRF header on this host.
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

	/** Screenshots in each game's own order. At most BATCH.thumbnails games at once. */
	gameThumbnails: defineEndpoint({
		url: () => `${THUMBNAILS}/games/multiget/thumbnails`,
		query: (p: {
			universeIds: readonly UniverseId[]
			size: ThumbnailSize
			countPerUniverse?: number
		}) => ({
			universeIds: p.universeIds.join(","),
			size: p.size,
			countPerUniverse: p.countPerUniverse ?? 1,
			defaults: true,
			format: "Png",
		}),
		parse: (json) => listOf(json, "data", readGameThumbnails),
	}),
}
