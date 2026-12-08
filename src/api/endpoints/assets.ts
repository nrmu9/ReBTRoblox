import { arrayOf, asInt, list, listOf, opt, shape, str, type Read } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { asAssetId, type AssetId } from "@/api/ids"

const readLocation = shape({ location: str })

const readAssetError = shape({ code: opt(asInt) })

const readLocate = shape({
	locations: list(readLocation),
	assetTypeId: opt(asInt),
	errors: opt(list(readAssetError), []),
})

export type LocateAnswer = Read<typeof readLocate>

/** One asset of a batch: its files, or the errors that refused it. */
const readLocated = shape({
	requestId: opt(str),
	locations: opt(list(readLocation), []),
	assetTypeId: opt(asInt),
	errors: opt(list(readAssetError), []),
})

export type LocatedAsset = Read<typeof readLocated>

const readLatestVersion = shape({ assetId: asAssetId, versionNumber: asInt, status: str })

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
		parse: readLocate,
	}),

	/** At most 50 at once. Works for any public place. */
	latestVersions: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://develop.roblox.com/v1/assets/latest-versions",
		body: (p: { assetIds: readonly AssetId[] }) => ({ assetIds: p.assetIds, versionStatus: "Published" }),
		parse: (json) => listOf(json, "results", readLatestVersion),
	}),

	/** Refused entries carry their own errors. */
	locations: defineEndpoint({
		method: "POST",
		write: false,
		// CORS may refuse the CSRF header on this host.
		csrf: false,
		url: () => "https://assetdelivery.roblox.com/v2/assets/batch",
		body: (p: { requests: readonly object[] }) => p.requests,
		parse: (json) => arrayOf(json, readLocated),
	}),
}
