import { isId, isRecord } from "@/platform/pageInput"
import { getJson } from "@/util"

export interface Outfit {
	id: number
	name: string
}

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

// Roblox caps a page at 50; the bound stops a looping token from going on forever.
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

export const parseOutfits = (json: unknown): Outfit[] =>
	isRecord(json) && Array.isArray(json["data"])
		? json["data"].flatMap((entry: unknown) =>
				isRecord(entry) && isId(entry["id"]) && typeof entry["name"] === "string"
					? [{ id: entry["id"], name: entry["name"] }]
					: [],
			)
		: []

/** Saved outfits only, as the editor's Creations lists them; null if a page failed. */
export const getOutfits = async (userId: number): Promise<Outfit[] | null> => {
	const outfits: Outfit[] = []
	let token = ""

	for (let page = 0; page < MAX_OUTFIT_PAGES; page++) {
		const json = await getJson(
			`https://avatar.roblox.com/v2/avatar/users/${userId}/outfits?outfitType=1&page=1&itemsPerPage=${OUTFITS_PER_PAGE}&isEditable=true${
				token ? `&paginationToken=${encodeURIComponent(token)}` : ""
			}`,
		)

		if (!isRecord(json)) {
			return null
		}

		outfits.push(...parseOutfits(json))
		token = typeof json["paginationToken"] === "string" ? json["paginationToken"] : ""

		if (!token) {
			break
		}
	}

	return outfits
}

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
		items = getJson(`https://avatar.roblox.com/v1/outfits/${outfitId}/details`).then((json) =>
			isRecord(json) ? parseOutfitItems(json) : null,
		)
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
