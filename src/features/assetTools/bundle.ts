import type { AssetMeta, AvatarAppearance } from "@/api/endpoints/avatar"

export interface OutfitAsset {
	id: number
	meta: AssetMeta | undefined
}

export interface AvatarOutfit {
	id: number | undefined
	assets: OutfitAsset[]
}

/** avatar's /v3/outfits/{id}/details, when it is a whole avatar's outfit. */
export const readAvatarOutfit = (json: AvatarAppearance): AvatarOutfit | null =>
	json.outfitType === "Avatar"
		? { id: json.id, assets: json.assets.map(({ id, meta }) => ({ id, meta })) }
		: null
