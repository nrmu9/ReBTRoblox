import {
	asId,
	asInt,
	dict,
	isId,
	isRecord,
	isoTime,
	lengthOf,
	list,
	num,
	oneOf,
	opt,
	readPage,
	shape,
	str,
	type Read,
	type Reader,
} from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const AVATAR = "https://avatar.roblox.com"

const readVector = shape({ X: opt(num), Y: opt(num), Z: opt(num) })

const META_FIELDS = {
	position: opt(readVector),
	rotation: opt(readVector),
	scale: opt(readVector),
	order: opt(asInt),
	version: opt(asInt),
}

const readMetaFields = shape(META_FIELDS)

/** Roblox's per asset meta: the adjusted position, rotation and scale, layering order and more. */
export type AssetMeta = Read<typeof readMetaFields> & { readonly [key: string]: unknown }

// Kept whole, as the engine sends it back to Roblox's renderer.
const readMeta: Reader<AssetMeta> = (value) => {
	const fields = readMetaFields(value)

	if (!fields || !isRecord(value)) {
		return null
	}

	const rest = Object.fromEntries(Object.entries(value).filter(([key]) => !Object.hasOwn(META_FIELDS, key)))
	return { ...rest, ...fields }
}

const readAvatarAsset = shape({
	id: asId,
	name: opt(str, ""),
	assetType: shape({ id: asId }),
	meta: opt(readMeta),
})

export type AvatarAsset = Read<typeof readAvatarAsset>

const readScales = shape({
	height: num,
	width: num,
	head: num,
	depth: num,
	proportion: num,
	bodyType: num,
})

export type AvatarScales = Read<typeof readScales>

export const PLAYER_TYPES = ["R6", "R15"] as const

/** An avatar, or a saved outfit's whole look. Outfits name their scales `scale`. */
const readAppearance = shape({
	id: opt(asId),
	outfitType: opt(str),
	assets: list(readAvatarAsset),
	bodyColor3s: dict(str),
	scales: opt(readScales),
	scale: opt(readScales),
	playerAvatarType: opt(oneOf(PLAYER_TYPES), "R15"),
	emotes: opt(list(shape({ assetId: asId })), []),
})

export type AvatarAppearance = Read<typeof readAppearance>

const readRange = shape({ min: num, max: num, increment: num })

const readBoundGroups = dict(dict(dict(num)))

const readRules = shape({
	scales: dict(readRange),
	wearableAssetTypes: opt(list(shape({ id: asId, maxNumber: asInt })), []),
	defaultClothingAssetLists: opt(
		shape({
			defaultShirtAssetIds: opt(list(asId), []),
			defaultPantAssetIds: opt(list(asId), []),
		}),
	),
	minimumDeltaEBodyColorDifference: opt(num),
	// By type name, then position, rotation or scale, then axis like xPosition.
	accessoryRefinementLowerBounds: opt(readBoundGroups, {}),
	accessoryRefinementUpperBounds: opt(readBoundGroups, {}),
})

export type AvatarRules = Read<typeof readRules>

const readRenderError = shape({ code: opt(asInt), field: opt(str) })

export type RenderError = Read<typeof readRenderError>

/** A render answer, or the errors of a refused one. */
export const readRenderAnswer = shape({
	state: opt(str),
	imageUrl: opt(str),
	errors: opt(list(readRenderError)),
})

/** The render's own file on Roblox's CDN, naming its obj. */
export const readRenderFile = shape({ obj: str })

export interface OutfitEntry {
	id: number
	name: string
}

export type InventorySortOption = "recentAdded" | "recentEquipped"

const readInventoryEntry = shape({
	itemId: asId,
	itemName: opt(str, ""),
	/** itemType is an AvatarItemType. For an asset, itemSubType is its asset type. */
	itemCategory: shape({ itemType: asInt, itemSubType: opt(asId, null) }),
	acquisitionTime: opt(isoTime, null),
	lastEquipTime: opt(isoTime, null),
	/** A bundle's outfit. */
	outfitDetail: opt(
		shape({
			assets: opt(list(shape({ id: asId, assetType: shape({ id: asId, name: opt(str, "") }) })), []),
		}),
		null,
	),
})

export type InventoryEntry = Read<typeof readInventoryEntry>

const readOutfit = (item: unknown): OutfitEntry | null =>
	isRecord(item) && isId(item["id"]) && typeof item["name"] === "string"
		? { id: item["id"], name: item["name"] }
		: null

const field = (key: string) => (json: unknown) =>
	isRecord(json) && key in json ? { model: json[key] } : null

const SELECTION_TYPES = [0, 1, 2, 3, 4, 5]

export const avatar = {
	/** Avatar limits and defaults such as scales and accessory refinement bounds. */
	rules: defineEndpoint({
		url: () => `${AVATAR}/v1/avatar-rules`,
		parse: readRules,
	}),

	current: defineEndpoint({
		url: () => `${AVATAR}/v2/avatar/avatar`,
		parse: readAppearance,
	}),

	ofUser: defineEndpoint({
		url: (p: { userId: number }) => `${AVATAR}/v2/avatar/users/${p.userId}/avatar`,
		parse: readAppearance,
	}),

	wearing: defineEndpoint({
		url: (p: { userId: number }) => `${AVATAR}/v1/users/${p.userId}/currently-wearing`,
		parse: (json) => {
			const ids = isRecord(json) ? json["assetIds"] : null
			return Array.isArray(ids) ? ids.filter(isId) : null
		},
	}),

	inventory: defineEndpoint({
		url: () => `${AVATAR}/v1/avatar-inventory`,
		query: (p: { sort: InventorySortOption; pageLimit: number; cursor?: string }) => ({
			sortOption: p.sort,
			pageLimit: p.pageLimit,
			pageToken: p.cursor || null,
		}),
		parse: (json) =>
			readPage(json, readInventoryEntry, { items: "avatarInventoryItems", next: "nextPageToken" }),
	}),

	/** Saved outfits as the editor's Creations tab lists them. */
	outfits: defineEndpoint({
		url: (p: { userId: number; perPage: number; cursor?: string }) =>
			`${AVATAR}/v2/avatar/users/${p.userId}/outfits`,
		query: (p) => ({
			outfitType: 1,
			page: 1,
			itemsPerPage: p.perPage,
			isEditable: true,
			paginationToken: p.cursor || null,
		}),
		parse: (json) => readPage(json, readOutfit, { next: "paginationToken" }),
	}),

	/** The outfit's assets with their types. */
	outfitItems: defineEndpoint({
		url: (p: { outfitId: number }) => `${AVATAR}/v1/outfits/${p.outfitId}/details`,
		parse: shape({ assets: list(readAvatarAsset) }),
	}),

	/** The whole look with assets, body colors, scale and outfitType. */
	outfit: defineEndpoint({
		url: (p: { outfitId: number }) => `${AVATAR}/v3/outfits/${p.outfitId}/details`,
		parse: readAppearance,
	}),

	/** The current avatar in the editor's own shape. */
	look: defineEndpoint({
		url: () => `${AVATAR}/v4/avatar`,
		query: () => ({ selectionTypes: SELECTION_TYPES }),
		parse: field("avatarModel"),
	}),

	outfitLook: defineEndpoint({
		url: (p: { outfitId: number }) => `${AVATAR}/v4/outfits/${p.outfitId}/details`,
		query: () => ({ checkAssetAvailability: true }),
		parse: field("outfitModel"),
	}),

	/** Sets one part of a look. The editor sends several in a row. */
	update: defineEndpoint({
		method: "PATCH",
		write: true,
		what: "change your avatar",
		url: () => `${AVATAR}/v4/avatar`,
		body: (p: { update: object }) => p.update,
		parse: (json) => ({ json }),
	}),

	setBodyColors: defineEndpoint({
		method: "POST",
		write: true,
		what: "change your avatar's body colors",
		url: () => `${AVATAR}/v2/avatar/set-body-colors`,
		body: (p: { bodyColor3s: Record<string, string> }) => p.bodyColor3s,
		parse: shape({ errors: opt(lengthOf) }),
	}),

	/** Renders a look into a thumbnail without changing the account. */
	render: defineEndpoint({
		method: "POST",
		write: false,
		url: () => `${AVATAR}/v1/avatar/render`,
		body: (p: { request: object }) => p.request,
		parse: readRenderAnswer,
	}),
}
