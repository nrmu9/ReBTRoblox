import { defineFeature } from "@/core/features/define"
import { html } from "@/core/html"
import { ITEM, isReactItemPage, itemContainer } from "@/feat/itemDetails/dom"
import { RobuxToCash } from "@/feat/robuxToCash"

/** The older item page (badges, passes): the price in cash next to the Robux. */
export const itemLegacyCashFeature = defineFeature({
	id: "itemLegacyCash",
	settings: "itemdetails.enabled",
	pages: "itemdetails",
	live: false,
	async run(ctx) {
		const container = await itemContainer(ctx)

		if (!container || isReactItemPage(container)) {
			return
		}

		const price = await ctx.waitFor<HTMLElement>(ITEM.robuxPrice, { root: container })
		const robux = Number.parseInt((price?.textContent ?? "").replace(/\D/g, ""), 10)

		if (price && Number.isSafeInteger(robux) && RobuxToCash.isEnabled()) {
			price.append(html`<span class="btr-robuxToCash-big"> (${RobuxToCash.convert(robux)})</span>`)
		}
	},
})
