import { isRecord, recordWithLists } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

export interface AssetLookup {
	/** The asset's id and version and the like, as assetdelivery reads them. */
	query: string
	/** Asks for the file in this format, such as a mesh version. */
	format?: string | undefined
	/** As the browser's own asset requests are marked, for assets only those may read. */
	browserAssetRequest?: boolean | undefined
}

export const assets = {
	/** Where one asset's file is; Chrome only lets the background send these headers. */
	locate: defineEndpoint({
		url: (p: AssetLookup) => `https://assetdelivery.roblox.com/v2/asset/?${p.query}`,
		headers: (p) => ({
			...(p.format ? { "Roblox-AssetFormat": p.format } : {}),
			...(p.browserAssetRequest ? { "Roblox-Browser-Asset-Request": "true" } : {}),
		}),
		parse: (json) => recordWithLists(json, "locations"),
	}),

	/** At most 50 at once; works for any public place. */
	latestVersions: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://develop.roblox.com/v1/assets/latest-versions",
		body: (p: { assetIds: readonly number[] }) => ({ assetIds: p.assetIds, versionStatus: "Published" }),
		parse: (json) => (isRecord(json) ? json : null),
	}),

	/** Where each asset's file is; entries Roblox refused carry their own errors. */
	locations: defineEndpoint({
		method: "POST",
		write: false,
		// Sent without a token before the client existed; kept so, as CORS may refuse the header.
		csrf: false,
		url: () => "https://assetdelivery.roblox.com/v2/assets/batch",
		body: (p: { requests: readonly object[] }) => p.requests,
		parse: (json) => (Array.isArray(json) ? (json as unknown[]) : null),
	}),
}
