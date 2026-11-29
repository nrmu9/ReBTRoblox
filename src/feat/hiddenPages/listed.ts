import { api, orNull } from "@/api"
import type { ItemRef } from "@/feat/hiddenPages/paths"

/** Null when Roblox didn't answer; false when it answered without the item. */
export const isItemListed = async (item: ItemRef): Promise<boolean | null> => {
	const found = await orNull(api.catalog.itemDetails({ items: [{ itemType: item.type, id: item.id }] }))
	return found ? found.some((entry) => entry.id === item.id) : null
}
