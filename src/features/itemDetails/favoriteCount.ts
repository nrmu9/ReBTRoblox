import { api, orNull } from "@/api"
import { catalog } from "@/api/endpoints/catalog"
import { defineFeature } from "@/runtime/define"
import { keepText } from "@/dom/elements"
import { formatNumber } from "@/util"
import { ITEM, itemRoute } from "@/features/itemDetails/dom"
import { waitForRobloxResponse } from "@/api/robloxResponses"

/** The favorite button's exact count instead of Roblox's rounded one. */
export const itemFavoriteCountFeature = defineFeature({
	id: "itemFavoriteCount",
	settings: ["itemdetails.enabled", "itemdetails.exactCounts"],
	pages: "itemdetails",
	live: false,
	async run(ctx) {
		const route = itemRoute(ctx)

		if (!route || (route.category !== "catalog" && route.category !== "bundles")) {
			return
		}

		const params = { kind: route.category === "bundles" ? "bundles" : "assets", id: route.id } as const
		const url = catalog.favoriteCount.url(params)

		// Roblox asks for the count itself, and its answer is in before the button is drawn.
		const answer: unknown = await waitForRobloxResponse((responseUrl) => responseUrl === url)
		const count = typeof answer === "number" ? answer : await orNull(api.catalog.favoriteCount(params))

		if (typeof count !== "number") {
			return
		}

		const exact = formatNumber(count)

		// React writes its rounded count back whenever it renders the button again.
		ctx.watch<HTMLElement>(ITEM.favoriteCount, (label) =>
			keepText(label, () => exact, undefined, ctx.signal),
		)
	},
})
