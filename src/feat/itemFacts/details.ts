import { getJson } from "@/core/util"
import { waitForRobloxResponse } from "@/feat/robloxResponses"
import type { ItemRef } from "@/feat/hiddenPages/paths"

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

const cache = new Map<string, Promise<Record<string, unknown> | null>>()

/** Roblox's item page asks for these itself, so its answer is reused. */
export const getItemDetails = (item: ItemRef): Promise<Record<string, unknown> | null> => {
	const key = `${item.type}:${item.id}`
	let pending = cache.get(key)

	if (!pending) {
		pending = waitForRobloxResponse((url) => isDetailsUrl(url, item))
			.then(
				(json) =>
					json ??
					getJson(`https://catalog.roblox.com${DETAILS_PATH(item.id)}?itemType=${item.type}`),
			)
			.then((json) => (json && typeof json === "object" && json.id === item.id ? json : null))
		cache.set(key, pending)
	}

	return pending
}
