import { isRecord } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

export const assets = {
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
