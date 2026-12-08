import { isId, isRecord, listOf, num } from "@/api/check"

export interface OutfitAsset {
	id: number
	meta: Record<string, unknown> | undefined
}

export interface AvatarOutfit {
	id: number | undefined
	assets: OutfitAsset[]
}

const readOutfitAsset = (item: unknown): OutfitAsset | null =>
	isRecord(item) && isId(item["id"])
		? { id: item["id"], meta: isRecord(item["meta"]) ? item["meta"] : undefined }
		: null

/** avatar's /v3/outfits/{id}/details, when it is a whole avatar's outfit. */
export const readAvatarOutfit = (json: unknown): AvatarOutfit | null =>
	isRecord(json) && json["outfitType"] === "Avatar"
		? { id: num(json["id"]) ?? undefined, assets: listOf(json, "assets", readOutfitAsset) ?? [] }
		: null
