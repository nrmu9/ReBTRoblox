import { readPage, recordWithLists, withId } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const DEVELOP = "https://develop.roblox.com"

export const develop = {
	/** The older asset API, which still describes a moderated asset. */
	assets: defineEndpoint({
		url: () => `${DEVELOP}/v1/assets`,
		query: (p: { assetIds: readonly number[] }) => ({ assetIds: p.assetIds.join(",") }),
		parse: (json) => recordWithLists(json, "data"),
	}),

	/** A page of a game's places, each kept as Roblox sent it. */
	places: defineEndpoint({
		url: (p: { universeId: number; cursor?: string }) => `${DEVELOP}/v2/universes/${p.universeId}/places`,
		query: (p) => ({ limit: 100, cursor: p.cursor || null }),
		parse: (json) => readPage(json, withId()),
	}),
}
