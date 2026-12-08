import { asId, bool, creatorType, isoTime, listOf, opt, readPage, shape, str, type Read } from "@/api/check"
import { asAssetId, asPlaceId, type AssetId, type UniverseId } from "@/api/ids"
import { defineEndpoint } from "@/api/endpoint"

const readPlace = shape({
	id: asPlaceId,
	name: opt(str, ""),
	isRootPlace: opt(bool, false),
	created: opt(isoTime, 0),
	updated: opt(isoTime, 0),
})

export type UniversePlaceEntry = Read<typeof readPlace>

const readAsset = shape({
	id: asAssetId,
	typeId: opt(asId, null),
	name: opt(str, ""),
	description: opt(str, ""),
	/** ISO date. */
	created: opt(str, ""),
	updated: opt(str, ""),
	isModerated: opt(bool, null),
	creator: opt(shape({ targetId: asId, type: opt(creatorType, null) }), null),
})

export type DevelopAsset = Read<typeof readAsset>

const DEVELOP = "https://develop.roblox.com"

export const develop = {
	/** The older asset API. It still describes moderated assets. */
	assets: defineEndpoint({
		url: () => `${DEVELOP}/v1/assets`,
		query: (p: { assetIds: readonly AssetId[] }) => ({ assetIds: p.assetIds.join(",") }),
		parse: (json) => listOf(json, "data", readAsset),
	}),

	places: defineEndpoint({
		url: (p: { universeId: UniverseId; cursor?: string }) =>
			`${DEVELOP}/v2/universes/${p.universeId}/places`,
		query: (p) => ({ limit: 100, cursor: p.cursor || null }),
		parse: (json) => readPage(json, readPlace),
	}),
}
