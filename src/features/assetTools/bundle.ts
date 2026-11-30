import { isId, isRecord, listOf, num, str } from "@/api/check"

export interface BundleItem {
	id: number
	name: string
	type: string
}

export interface BundleDetails {
	bundleType: string | null
	items: BundleItem[]
}

const readBundleItem = (item: unknown): BundleItem | null =>
	isRecord(item) && isId(item["id"])
		? { id: item["id"], name: str(item["name"]) ?? "", type: str(item["type"]) ?? "" }
		: null

/** catalog's /v1/bundles/{id}/details. */
export const readBundleDetails = (json: unknown): BundleDetails | null => {
	const items = listOf(json, "items", readBundleItem)
	return items && isRecord(json) ? { bundleType: str(json["bundleType"]), items } : null
}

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
