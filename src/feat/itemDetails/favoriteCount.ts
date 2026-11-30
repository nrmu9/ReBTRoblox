import { api, ENDPOINTS, orNull } from "@/api"
import { defineFeature } from "@/core/features/define"
import { keepText } from "@/core/elements"
import { formatNumber } from "@/core/util"
import { ITEM, itemRoute } from "@/feat/itemDetails/dom"
import { waitForRobloxResponse } from "@/feat/robloxResponses"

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
		const url = ENDPOINTS.catalog.favoriteCount.url(params)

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
