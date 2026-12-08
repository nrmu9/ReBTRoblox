import { asId, bool, isoTime, opt, readPage, recordWithLists, shape, str, type Read } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const readPlace = shape({
	id: asId,
	name: opt(str, ""),
	isRootPlace: opt(bool, false),
	created: opt(isoTime, 0),
	updated: opt(isoTime, 0),
})

export type UniversePlaceEntry = Read<typeof readPlace>

const DEVELOP = "https://develop.roblox.com"

export const develop = {
	/** The older asset API. It still describes moderated assets. */
	assets: defineEndpoint({
		url: () => `${DEVELOP}/v1/assets`,
		query: (p: { assetIds: readonly number[] }) => ({ assetIds: p.assetIds.join(",") }),
		parse: (json) => recordWithLists(json, "data"),
	}),

	places: defineEndpoint({
		url: (p: { universeId: number; cursor?: string }) => `${DEVELOP}/v2/universes/${p.universeId}/places`,
		query: (p) => ({ limit: 100, cursor: p.cursor || null }),
		parse: (json) => readPage(json, readPlace),
	}),
}
