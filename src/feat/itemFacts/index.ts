import { defineFeature } from "@/core/features/define"
import type { ItemRef } from "@/feat/hiddenPages/paths"
import { itemRoute } from "@/feat/itemDetails/dom"
import { showBundles } from "@/feat/itemFacts/bundles"
import { getItemDetails } from "@/feat/itemFacts/details"
import { showFriendOwners } from "@/feat/itemFacts/friendOwners"
import { showOwnership } from "@/feat/itemFacts/ownership"
import { showPreviousPrice } from "@/feat/itemFacts/price"
import { factRows } from "@/feat/itemFacts/rows"

/** Facts rows on catalog items and bundles: part of bundle, previous price, owned since, friends. */
export const itemFactsFeature = defineFeature({
	id: "itemFacts",
	settings: "itemdetails.enabled",
	pages: "itemdetails",
	run(ctx) {
		const route = itemRoute(ctx)

		if (!route || (route.category !== "catalog" && route.category !== "bundles") || route.id <= 0) {
			return
		}

		const { settings, signal } = ctx
		const item: ItemRef = { type: route.category === "bundles" ? "Bundle" : "Asset", id: route.id }
		const show = factRows(signal)

		if (item.type === "Asset" && settings.get("itemdetails.partOfBundle")) {
			void showBundles(item.id, show)
		}

		if (settings.get("itemdetails.friendsOwn")) {
			void showFriendOwners(item, show)
		}

		const wantsDetails =
			settings.get("itemdetails.previousPrice") ||
			settings.get("itemdetails.ownedSince") ||
			settings.get("itemdetails.lastEquipped")

		if (wantsDetails) {
			void getItemDetails(item).then((details) => {
				if (settings.get("itemdetails.previousPrice")) {
					showPreviousPrice(details, show)
				}

				void showOwnership(item, details, show, signal)
			})
		}
	},
})
