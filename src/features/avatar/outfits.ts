import { api, orNull, pages } from "@/api"
import type { AvatarAsset, OutfitEntry } from "@/api/endpoints/avatar"
import type { UserId } from "@/api/ids"

export type Outfit = OutfitEntry

export interface OutfitItem {
	id: number
	name: string
	assetTypeId: number
}

// Roblox caps a page at 50. The page bound stops a looping cursor from going on forever.
const OUTFITS_PER_PAGE = 50
const MAX_OUTFIT_PAGES = 20

/** Saved outfits only, as the editor's Creations lists them. Each page is also passed on as it comes. Null if one failed. */
export const getOutfits = (
	userId: UserId,
	onItems?: (outfits: readonly Outfit[]) => void,
): Promise<Outfit[] | null> =>
	pages(
		api.avatar.outfits,
		{ userId, perPage: OUTFITS_PER_PAGE },
		{ maxPages: MAX_OUTFIT_PAGES, ...(onItems && { onItems }) },
	)

export const parseOutfitItems = (json: { assets: readonly AvatarAsset[] }): OutfitItem[] =>
	json.assets.map((asset) => ({ id: asset.id, name: asset.name, assetTypeId: asset.assetType.id }))

const outfitItems = new Map<number, Promise<OutfitItem[] | null>>()

export const getOutfitItems = (outfitId: number): Promise<OutfitItem[] | null> => {
	let items = outfitItems.get(outfitId)

	if (!items) {
		items = orNull(api.avatar.outfitItems({ outfitId })).then((json) => json && parseOutfitItems(json))
		outfitItems.set(outfitId, items)
		void items.then((result) => result || outfitItems.delete(outfitId))
	}

	return items
}
