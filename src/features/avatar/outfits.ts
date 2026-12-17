import { api, orNull, pages } from "@/api"
import type { AvatarAsset, OutfitEntry } from "@/api/endpoints/avatar"
import { outfitDetails } from "@/api/cache"
import type { UserId } from "@/api/ids"
import { SECOND } from "@/util/time"

export type Outfit = OutfitEntry

export interface OutfitItem {
	id: number
	name: string
	assetTypeId: number
}

// Roblox caps a page at 50. The page bound stops a looping cursor from going on forever.
const OUTFITS_PER_PAGE = 50
const MAX_OUTFIT_PAGES = 20

const firstPage = (userId: UserId) => api.avatar.outfits({ userId, perPage: OUTFITS_PER_PAGE })

const AHEAD_KEPT = 30 * SECOND
let ahead: { userId: UserId; at: number; page: ReturnType<typeof firstPage> } | null = null

/** Asks for the first page now, for a getOutfits soon after. */
export const loadOutfitsAhead = async (userId: UserId): Promise<readonly Outfit[]> => {
	if (ahead?.userId !== userId || Date.now() - ahead.at > AHEAD_KEPT) {
		ahead = { userId, at: Date.now(), page: firstPage(userId) }
	}

	return (await orNull(ahead.page))?.items ?? []
}

const takeAhead = (userId: UserId) => {
	const taken = ahead
	ahead = null
	return taken?.userId === userId && Date.now() - taken.at <= AHEAD_KEPT ? orNull(taken.page) : null
}

/** Saved outfits only, as the editor's Creations lists them. Each page is also passed on as it comes. Null if one failed. */
export const getOutfits = (
	userId: UserId,
	onItems?: (outfits: readonly Outfit[]) => void,
): Promise<Outfit[] | null> =>
	pages<{ userId: UserId; perPage: number }, Outfit>(
		async (params, options) =>
			(params.cursor ? null : await takeAhead(userId)) ?? api.avatar.outfits(params, options),
		{ userId, perPage: OUTFITS_PER_PAGE },
		{ maxPages: MAX_OUTFIT_PAGES, ...(onItems && { onItems }) },
	)

export const parseOutfitItems = (json: { assets: readonly AvatarAsset[] }): OutfitItem[] =>
	json.assets.map((asset) => ({ id: asset.id, name: asset.name, assetTypeId: asset.assetType.id }))

export const getOutfitItems = async (outfitId: number): Promise<OutfitItem[] | null> => {
	const look = await outfitDetails.get(outfitId)
	return look && parseOutfitItems(look)
}
