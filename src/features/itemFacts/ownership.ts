import { SETTINGS } from "@/platform/settings"
import type { ItemRef } from "@/features/hiddenPages/paths"
import { refreshInventoryTimes } from "@/features/itemFacts/inventory"
import {
	ASSET_ITEM_TYPE,
	OUTFIT_ITEM_TYPE,
	bundleOutfitId,
	inventoryKey,
	ownedTimes,
} from "@/features/itemFacts/parse"
import { type ShowFact, formatFactDate } from "@/features/itemFacts/rows"
import { loggedInUserPromise } from "@/runtime/user"

const inventoryKeyOf = (item: ItemRef, details: Record<string, unknown>): string | null => {
	if (item.type === "Asset") {
		return inventoryKey(ASSET_ITEM_TYPE, item.id)
	}

	const outfitId = bundleOutfitId(details)
	return outfitId ? inventoryKey(OUTFIT_ITEM_TYPE, outfitId) : null
}

export const showOwnership = async (
	item: ItemRef,
	details: Record<string, unknown> | null,
	show: ShowFact,
	signal: AbortSignal,
) => {
	const wantsOwned = SETTINGS.get("itemdetails.ownedSince")
	const wantsEquipped = SETTINGS.get("itemdetails.lastEquipped")
	const key = details?.["owned"] === true ? inventoryKeyOf(item, details) : null

	if (!key || !(wantsOwned || wantsEquipped)) {
		return
	}

	const userId = await loggedInUserPromise
	let shown = { acquired: null as number | null, equipped: null as number | null }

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
