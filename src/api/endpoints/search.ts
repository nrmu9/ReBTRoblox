import { asRecord, isRecord, listOf, recordWithLists } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const APIS = "https://apis.roblox.com"

export type OmniPageType = "all" | "Game"

export interface SearchGroup {
	contentGroupType: string
	contents: Record<string, unknown>[]
}

const readGroup = (item: unknown): SearchGroup | null =>
	isRecord(item)
		? {
				contentGroupType:
					typeof item["contentGroupType"] === "string" ? item["contentGroupType"] : "",
				contents: listOf(item, "contents", asRecord) ?? [],
			}
		: null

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

	/** The home page's sorts, including Continue. Roblox expects a fresh session id each time. */
	landing: defineEndpoint({
		url: () => `${APIS}/search-landing-page-api/v1`,
		query: (p: { sessionId: string }) => ({ sessionId: p.sessionId }),
		parse: (json) => recordWithLists(json, "sorts"),
	}),
}
