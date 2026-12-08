import { api, orNull, pages } from "@/api"
import type { OutfitEntry } from "@/api/endpoints/avatar"
import { isId, isRecord } from "@/platform/pageInput"

export type Outfit = OutfitEntry

export interface OutfitItem {
	id: number
	name: string
	assetTypeId: number
}

export interface AvatarLook {
	bodyColors: Record<string, string> | null
	scales: Record<string, number> | null
	playerAvatarType: "R6" | "R15" | null
	assets: { id: number; meta?: unknown }[]
}

// Roblox caps a page at 50. The page bound stops a looping cursor from going on forever.
const OUTFITS_PER_PAGE = 50
const MAX_OUTFIT_PAGES = 20

const BODY_PARTS = [
	"headColor",
	"torsoColor",
	"rightArmColor",
	"leftArmColor",
	"rightLegColor",
	"leftLegColor",
]
const SCALES = ["height", "width", "head", "depth", "proportion", "bodyType"]

/** Saved outfits only, as the editor's Creations lists them. Each page is also passed on as it comes. Null if one failed. */
export const getOutfits = (
	userId: number,
	onItems?: (outfits: readonly Outfit[]) => void,
): Promise<Outfit[] | null> =>
	pages(
		api.avatar.outfits,
		{ userId, perPage: OUTFITS_PER_PAGE },
		{ maxPages: MAX_OUTFIT_PAGES, ...(onItems && { onItems }) },
	)

export const parseOutfitItems = (json: unknown): OutfitItem[] =>
	isRecord(json) && Array.isArray(json["assets"])
		? json["assets"].flatMap((asset: unknown) =>
				isRecord(asset) &&
				isId(asset["id"]) &&
				isRecord(asset["assetType"]) &&
				isId(asset["assetType"]["id"])
					? [
							{
								id: asset["id"],
								name: String(asset["name"] ?? ""),
								assetTypeId: asset["assetType"]["id"],
							},
						]
					: [],
			)
		: []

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

const pickNumbers = (value: unknown, keys: string[]): Record<string, number> | null =>
	isRecord(value) && keys.every((key) => typeof value[key] === "number")
		? Object.fromEntries(keys.map((key) => [key, value[key] as number]))
		: null

const pickColors = (value: unknown): Record<string, string> | null =>
	isRecord(value) &&
	BODY_PARTS.every((key) => typeof value[key] === "string" && /^[0-9a-f]{6}$/i.test(value[key]))
		? Object.fromEntries(BODY_PARTS.map((key) => [key, value[key] as string]))
		: null

/** The avatarModel of v4/avatar or the outfitModel of v4 outfit details, which share a shape. */
export const parseLook = (model: unknown): AvatarLook | null => {
	if (!isRecord(model) || !Array.isArray(model["assets"])) {
		return null
	}

	const type = model["playerAvatarType"]

	return {
		bodyColors: pickColors(model["bodyColors"]),
		scales: pickNumbers(model["scales"] ?? model["scale"], SCALES),
		playerAvatarType: type === "R6" || type === "R15" ? type : null,
		assets: model["assets"].flatMap((asset: unknown) =>
			isRecord(asset) && isId(asset["id"])
				? [asset["meta"] ? { id: asset["id"], meta: asset["meta"] } : { id: asset["id"] }]
				: [],
		),
	}
}

/** The PATCH bodies to put on a look, in the order and split Roblox's editor uses for an outfit. */
export const lookUpdates = (look: AvatarLook, current: AvatarLook | null): object[] => {
	const update = (type: string, model: object) => ({
		updateTypes: [type],
		avatarDefinition: { updateAvatarModel: model },
	})

	const updates: object[] = []

	if (look.bodyColors) {
		updates.push(update("UpdateBodyColors", { bodyColors: look.bodyColors }))
	}

	if (look.scales) {
		updates.push(update("UpdateScales", { scales: look.scales }))
	}

	// Switching type changes what can be worn, so it goes before the assets.
	if (look.playerAvatarType && look.playerAvatarType !== current?.playerAvatarType) {
		updates.push(update("UpdateAvatarType", { playerAvatarType: look.playerAvatarType }))
	}

	updates.push(update("UpdateAssets", { assets: look.assets }))
	return updates
}

/** Asset ids Roblox wouldn't put on, from a v4/avatar answer. */
export const refusedAssets = (json: unknown): number[] => {
	if (!isRecord(json)) {
		return []
	}

	if (Array.isArray(json["invalidAssetIds"])) {
		return json["invalidAssetIds"].filter(isId)
	}

	const invalid =
		json["invalidAssets"] ?? (isRecord(json["validation"]) ? json["validation"]["invalidAssets"] : null)
	return Array.isArray(invalid)
		? invalid.flatMap((asset) => (isRecord(asset) && isId(asset["id"]) ? [asset["id"]] : []))
		: []
}
