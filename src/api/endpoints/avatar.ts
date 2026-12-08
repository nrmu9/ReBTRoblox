import { asRecord, isId, isRecord, readPage, recordWithLists } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const AVATAR = "https://avatar.roblox.com"

const record = asRecord

export interface OutfitEntry {
	id: number
	name: string
}

export type InventorySortOption = "recentAdded" | "recentEquipped"

const readOutfit = (item: unknown): OutfitEntry | null =>
	isRecord(item) && isId(item["id"]) && typeof item["name"] === "string"
		? { id: item["id"], name: item["name"] }
		: null

const withAssets = (json: unknown) => recordWithLists(json, "assets")

const field = (key: string) => (json: unknown) =>
	isRecord(json) && key in json ? { model: json[key] } : null

const SELECTION_TYPES = [0, 1, 2, 3, 4, 5]

export const avatar = {
	/** Avatar limits and defaults such as scales and accessory refinement bounds. */
	rules: defineEndpoint({
		url: () => `${AVATAR}/v1/avatar-rules`,
		parse: record,
	}),

	current: defineEndpoint({
		url: () => `${AVATAR}/v2/avatar/avatar`,
		parse: withAssets,
	}),

	ofUser: defineEndpoint({
		url: (p: { userId: number }) => `${AVATAR}/v2/avatar/users/${p.userId}/avatar`,
		parse: withAssets,
	}),

	wearing: defineEndpoint({
		url: (p: { userId: number }) => `${AVATAR}/v1/users/${p.userId}/currently-wearing`,
		parse: (json) => {
			const ids = isRecord(json) ? json["assetIds"] : null
			return Array.isArray(ids) ? ids.filter(isId) : null
		},
	}),

	inventory: defineEndpoint({
		url: () => `${AVATAR}/v1/avatar-inventory`,
		query: (p: { sort: InventorySortOption; pageLimit: number; cursor?: string }) => ({
			sortOption: p.sort,
			pageLimit: p.pageLimit,
			pageToken: p.cursor || null,
		}),
		parse: (json) => readPage(json, record, { items: "avatarInventoryItems", next: "nextPageToken" }),
	}),

	/** Saved outfits as the editor's Creations tab lists them. */
	outfits: defineEndpoint({
		url: (p: { userId: number; perPage: number; cursor?: string }) =>
			`${AVATAR}/v2/avatar/users/${p.userId}/outfits`,
		query: (p) => ({
			outfitType: 1,
			page: 1,
			itemsPerPage: p.perPage,
			isEditable: true,
			paginationToken: p.cursor || null,
		}),
		parse: (json) => readPage(json, readOutfit, { next: "paginationToken" }),
	}),

	/** The outfit's assets with their types. */
	outfitItems: defineEndpoint({
		url: (p: { outfitId: number }) => `${AVATAR}/v1/outfits/${p.outfitId}/details`,
		parse: withAssets,
	}),

	/** The whole look with assets, body colors, scale and outfitType. */
	outfit: defineEndpoint({
		url: (p: { outfitId: number }) => `${AVATAR}/v3/outfits/${p.outfitId}/details`,
		parse: withAssets,
	}),

	/** The current avatar in the editor's own shape. */
	look: defineEndpoint({
		url: () => `${AVATAR}/v4/avatar`,
		query: () => ({ selectionTypes: SELECTION_TYPES }),
		parse: field("avatarModel"),
	}),

	outfitLook: defineEndpoint({
		url: (p: { outfitId: number }) => `${AVATAR}/v4/outfits/${p.outfitId}/details`,
		query: () => ({ checkAssetAvailability: true }),
		parse: field("outfitModel"),
	}),

	/** Sets one part of a look. The editor sends several in a row. */
	update: defineEndpoint({
		method: "PATCH",
		write: true,
		what: "change your avatar",
		url: () => `${AVATAR}/v4/avatar`,
		body: (p: { update: object }) => p.update,
		parse: (json) => ({ json }),
	}),

	setBodyColors: defineEndpoint({
		method: "POST",
		write: true,
		what: "change your avatar's body colors",
		url: () => `${AVATAR}/v2/avatar/set-body-colors`,
		body: (p: { bodyColor3s: Record<string, string> }) => p.bodyColor3s,
		parse: record,
	}),

	/** Renders a look into a thumbnail without changing the account. */
	render: defineEndpoint({
		method: "POST",
		write: false,
		url: () => `${AVATAR}/v1/avatar/render`,
		body: (p: { request: unknown }) => p.request,
		parse: record,
	}),
}
