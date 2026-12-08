import { isRecord, recordWithLists } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

export interface AssetLookup {
	/** assetdelivery's query string, such as the id and version. */
	query: string
	/** Asks for the file in this format, such as a mesh version. */
	format?: string | undefined
	/** Marks the request like the browser's own asset requests. Some assets only answer those. */
	browserAssetRequest?: boolean | undefined
}

export const assets = {
	/** Chrome only lets the background send these headers. */
	locate: defineEndpoint({
		url: (p: AssetLookup) => `https://assetdelivery.roblox.com/v2/asset/?${p.query}`,
		headers: (p) => ({
			...(p.format ? { "Roblox-AssetFormat": p.format } : {}),
			...(p.browserAssetRequest ? { "Roblox-Browser-Asset-Request": "true" } : {}),
		}),
		parse: (json) => recordWithLists(json, "locations"),
	}),

	/** At most 50 at once. Works for any public place. */
	latestVersions: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://develop.roblox.com/v1/assets/latest-versions",
		body: (p: { assetIds: readonly number[] }) => ({ assetIds: p.assetIds, versionStatus: "Published" }),
		parse: (json) => (isRecord(json) ? json : null),
	}),

	/** Refused entries carry their own errors. */
	locations: defineEndpoint({
		method: "POST",
		write: false,
		// CORS may refuse the CSRF header on this host.
		csrf: false,
		url: () => "https://assetdelivery.roblox.com/v2/assets/batch",
		body: (p: { requests: readonly object[] }) => p.requests,
		parse: (json) => (Array.isArray(json) ? (json as unknown[]) : null),
	}),
}
