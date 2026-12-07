import { api } from "@/api"
import { Batcher, type Ask } from "@/api/cache/batcher"
import type {
	BatchThumbnailRequest,
	BatchThumbnailType,
	Thumbnail,
	ThumbnailFormat,
	ThumbnailSize,
} from "@/api/endpoints/thumbnails"
import { BATCH } from "@/api/batches"
import { blockedStandIn, pendingStandIn, standInUrl } from "@/util/standIn"

export type ThumbType = BatchThumbnailType

export interface ThumbRequest {
	type: ThumbType
	id: number
	size: ThumbnailSize
	format?: ThumbnailFormat
	circular?: boolean
}

export type ThumbOptions = Pick<ThumbRequest, "format" | "circular">

const THUMB_TTL = 10 * 60e3
// Roblox makes a thumbnail nobody looked at in a while on demand, so a pending one is asked again.
const PENDING_TRIES = 4
const PENDING_WAIT = 1500

export const thumbKey = ({ type, id, size, format = "Png", circular = false }: ThumbRequest): string =>
	`${id}:${type}:${size}:${format}:${circular ? "circular" : "regular"}`

const toBatch = (request: ThumbRequest): BatchThumbnailRequest => ({
	requestId: thumbKey(request),
	type: request.type,
	targetId: request.id,
	size: request.size,
	format: request.format ?? "Png",
	isCircular: request.circular ?? false,
})

/** Only finished ones are kept: blocked, failed or pending urls are placeholders that may change. */
export const isReady = (thumb: Thumbnail): boolean => thumb.state === "Completed" && !!thumb.imageUrl

const batcher = new Batcher<ThumbRequest, Thumbnail>({
	// Every kind and size can share one request.
	max: BATCH.thumbnails,
	atOnce: 3,
	ttl: THUMB_TTL,
	key: thumbKey,
	load: async (requests) => {
		const answers = await api.thumbnails.batch({ requests: requests.map(toBatch) })
		return new Map(answers.map((answer) => [answer.requestId, answer]))
	},
	keep: isReady,
	again: { when: (thumb) => thumb.state === "Pending", tries: PENDING_TRIES, wait: PENDING_WAIT },
})

let standIns = false

const standInOf = (thumb: Thumbnail, { type, size, format = "Png" }: ThumbRequest) =>
	thumb.state === "Blocked"
		? blockedStandIn(type, thumb.targetId)
		: thumb.state === "Pending"
			? pendingStandIn(type, thumb.targetId, size, format)
			: null

const urlOf = (thumb: Thumbnail | null, request: ThumbRequest, placeholders = false) => {
	const standIn = thumb && standIns ? standInOf(thumb, request) : null

	if (standIn) {
		return standInUrl(standIn)
	}

	return thumb && (isReady(thumb) || (placeholders && thumb.state === "Blocked")) ? thumb.imageUrl : null
}

export interface ManyOptions extends ThumbOptions {
	/** Blocked ones answer with Roblox's placeholder image too. */
	placeholders?: boolean
}

export const thumbnails = {
	/** Roblox's answer as is, blocked ones included; null if it failed. */
	lookup: (request: ThumbRequest, ask?: Ask): Promise<Thumbnail | null> => batcher.get(request, ask),

	/** The image url once it's ready, or null. */
	get: async (request: ThumbRequest, ask?: Ask): Promise<string | null> =>
		urlOf(await batcher.get(request, ask), request),

	/** Urls by id, for the ones that are ready. */
	getMany: async (
		type: ThumbType,
		ids: readonly number[],
		size: ThumbnailSize,
		{ placeholders, ...options }: ManyOptions = {},
		ask?: Ask,
	): Promise<Map<number, string>> => {
		const unique = [...new Set(ids)]
		const found = await Promise.all(unique.map((id) => batcher.get({ ...options, type, id, size }, ask)))
		const urls = new Map<number, string>()

		unique.forEach((id, index) => {
			const url = urlOf(found[index] ?? null, { ...options, type, id, size }, placeholders)
			if (url) {
				urls.set(id, url)
			}
		})

		return urls
	},

	/** Roblox's answers by id, blocked ones included. */
	lookupMany: async (
		type: ThumbType,
		ids: readonly number[],
		size: ThumbnailSize,
		options: ThumbOptions = {},
		ask?: Ask,
	): Promise<Thumbnail[]> => {
		const unique = [...new Set(ids)]
		const found = await Promise.all(unique.map((id) => batcher.get({ ...options, type, id, size }, ask)))
		return found.filter((thumb) => thumb !== null)
	},

	peek: (request: ThumbRequest): string | null => urlOf(batcher.peek(request) ?? null, request),

	/** Blocked avatars and outfits, and pictures still pending, come back as stand-ins to draw over while this is on. */
	useStandIns: (on: boolean): void => {
		standIns = on
	},
}
