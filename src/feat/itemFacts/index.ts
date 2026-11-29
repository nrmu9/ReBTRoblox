import { SETTINGS } from "@/feat/settings"
import type { ItemRef } from "@/feat/hiddenPages/paths"
import { showBundles } from "@/feat/itemFacts/bundles"
import { getItemDetails } from "@/feat/itemFacts/details"
import { showFriendOwners } from "@/feat/itemFacts/friendOwners"
import { showOwnership } from "@/feat/itemFacts/ownership"
import { showPreviousPrice } from "@/feat/itemFacts/price"
import { factRows } from "@/feat/itemFacts/rows"

let current: AbortController | null = null

export const initItemFacts = (category: string, id: number) => {
	current?.abort()
	current = null

	if ((category !== "catalog" && category !== "bundles") || !Number.isSafeInteger(id) || id <= 0) {
		return
	}

	const item: ItemRef = { type: category === "bundles" ? "Bundle" : "Asset", id }
	const controller = new AbortController()
	const show = factRows(controller.signal)
	current = controller

	if (item.type === "Asset" && SETTINGS.get("itemdetails.partOfBundle")) {
		void showBundles(item.id, show)
	}

	if (SETTINGS.get("itemdetails.friendsOwn")) {
		void showFriendOwners(item, show)
	}

	const wantsDetails =
		SETTINGS.get("itemdetails.previousPrice") ||
		SETTINGS.get("itemdetails.ownedSince") ||
		SETTINGS.get("itemdetails.lastEquipped")

	if (wantsDetails) {
		void getItemDetails(item).then((details) => {
			if (SETTINGS.get("itemdetails.previousPrice")) {
				showPreviousPrice(details, show)
			}

			void showOwnership(item, details, show, controller.signal)
		})
	}
}
