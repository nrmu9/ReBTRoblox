import type { CatalogItem } from "@/api/endpoints/catalog"
import { SETTINGS } from "@/platform/settings"
import type { ItemRef } from "@/features/hiddenPages/paths"
import { refreshInventoryTimes } from "@/features/itemFacts/inventory"
import { bundleOutfitId, inventoryKey, ownedTimes } from "@/features/itemFacts/parse"
import { type ShowFact, formatFactDate } from "@/features/itemFacts/rows"
import { loggedInUserPromise } from "@/runtime/user"
import { AvatarItemType } from "@/api/enums"

const inventoryKeyOf = (item: ItemRef, details: CatalogItem): string | null => {
	if (item.type === "Asset") {
		return inventoryKey(AvatarItemType.Asset, item.id)
	}

	// The inventory lists a bundle as the outfit it puts on.
	const outfitId = bundleOutfitId(details)
	return outfitId ? inventoryKey(AvatarItemType.Bundle, outfitId) : null
}

export const showOwnership = async (
	item: ItemRef,
	details: CatalogItem | null,
	show: ShowFact,
	signal: AbortSignal,
) => {
	const wantsOwned = SETTINGS.get("itemdetails.ownedSince")
	const wantsEquipped = SETTINGS.get("itemdetails.lastEquipped")
	const key = details?.owned ? inventoryKeyOf(item, details) : null

	if (!key || !(wantsOwned || wantsEquipped)) {
		return
	}

	const userId = await loggedInUserPromise
	let shown: { acquired: number | null; equipped: number | null } = { acquired: null, equipped: null }

	await refreshInventoryTimes(userId, (index) => {
		const times = ownedTimes(index, key)

		if (signal.aborted) {
			return
		}

		if (wantsOwned && times.acquired && times.acquired !== shown.acquired) {
			show("owned", "Owned since", formatFactDate(times.acquired))
		}

		if (wantsEquipped && times.equipped && times.equipped !== shown.equipped) {
			show("equipped", "Last equipped", formatFactDate(times.equipped))
		}

		shown = times
	})
}
