import { api, orNull } from "@/api"
import { readCatalogItem, type CatalogItem } from "@/api/endpoints/catalog"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import type { ItemRef } from "@/features/hiddenPages/paths"

const DETAILS_PATH = (id: number) => `/v1/catalog/items/${id}/details`

const isDetailsUrl = (url: string, item: ItemRef): boolean => {
	try {
		const parsed = new URL(url)
		return (
			parsed.hostname === "catalog.roblox.com" &&
			parsed.pathname === DETAILS_PATH(item.id) &&
			parsed.searchParams.get("itemType")?.toLowerCase() === item.type.toLowerCase()
		)
	} catch {
		return false
	}
}

const cache = new Map<string, Promise<CatalogItem | null>>()

/** Roblox's item page asks for these itself, so its answer is reused. */
export const getItemDetails = (item: ItemRef): Promise<CatalogItem | null> => {
	const key = `${item.type}:${item.id}`
	const cached = cache.get(key)

	if (cached) {
		return cached
	}

	const pending = waitForRobloxResponse((url) => isDetailsUrl(url, item))
		.then((json) =>
			json ? readCatalogItem(json) : orNull(api.catalog.item({ itemType: item.type, id: item.id })),
		)
		.then((details) => (details?.id === item.id ? details : null))
	cache.set(key, pending)

	return pending
}
