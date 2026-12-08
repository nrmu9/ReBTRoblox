import { readPage, recordWithLists, withId } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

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
		parse: (json) => readPage(json, withId()),
	}),
}
