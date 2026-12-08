import { bool, list, listOf, num, opt, shape, str, type Read } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { asPlaceId, asUniverseId } from "@/api/ids"
import { recentGamesOf } from "@/features/home/continueOrder"

const APIS = "https://apis.roblox.com"

export type OmniPageType = "all" | "Game"

const readFoundGame = shape({
	universeId: asUniverseId,
	rootPlaceId: asPlaceId,
	name: str,
	isSponsored: opt(bool, false),
	canonicalUrlPath: opt(str, ""),
	playerCount: opt(num, 0),
	totalUpVotes: opt(num, 0),
	totalDownVotes: opt(num, 0),
})

/** Only a Game group's contents are read. Other kinds are left out. */
const readGroup = shape({
	contentGroupType: opt(str, ""),
	contents: opt(list(readFoundGame), []),
})

export type SearchGroup = Read<typeof readGroup>

export const search = {
	/** Roblox's search box results, grouped by kind. */
	omni: defineEndpoint({
		url: () => `${APIS}/search-api/omni-search`,
		query: (p: { query: string; sessionId: string; pageType: OmniPageType }) => ({
			searchQuery: p.query,
			sessionId: p.sessionId,
			pageType: p.pageType,
		}),
		parse: (json) => listOf(json, "searchResults", readGroup),
	}),

	/** Recently Visited from the home page's sorts. Roblox expects a fresh session id each time. */
	landing: defineEndpoint({
		url: () => `${APIS}/search-landing-page-api/v1`,
		query: (p: { sessionId: string }) => ({ sessionId: p.sessionId }),
		parse: recentGamesOf,
	}),
}
