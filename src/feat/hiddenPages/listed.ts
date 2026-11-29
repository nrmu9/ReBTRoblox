import { xsrfFetch } from "@/rbx/RobloxApi"
import type { ItemRef } from "@/feat/hiddenPages/paths"

/** Null when Roblox didn't answer; false when it answered without the item. */
export const isItemListed = async (item: ItemRef): Promise<boolean | null> => {
	const json = await xsrfFetch("https://catalog.roblox.com/v1/catalog/items/details", {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ items: [{ itemType: item.type, id: item.id }] }),
		xsrf: true,
	})
		.then((res) => (res.ok ? res.json() : null))
		.catch(() => null)

	return Array.isArray(json?.data) ? json.data.some((entry: any) => entry?.id === item.id) : null
}
