import { isId, isRecord, listOf } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

export type CatalogItemType = "Asset" | "Bundle"

/** Kept as Roblox sent it, once it has an id; features read the fields they need. */
export type CatalogItem = Record<string, unknown> & { id: number }

export const catalog = {
	/** At most BATCH.catalogItems at once; read-only despite the POST. */
	itemDetails: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://catalog.roblox.com/v1/catalog/items/details",
		body: (p: { items: readonly { itemType: CatalogItemType; id: number }[] }) => ({ items: p.items }),
		parse: (json) =>
			listOf(json, "data", (item) =>
				isRecord(item) && isId(item["id"]) ? (item as CatalogItem) : null,
			),
	}),

	/** The exact number of favorites, which the item page rounds. */
	favoriteCount: defineEndpoint({
		url: (p: { kind: "assets" | "bundles"; id: number }) =>
			`https://catalog.roblox.com/v1/favorites/${p.kind}/${p.id}/count`,
		parse: (json) => (typeof json === "number" ? json : null),
	}),
}
