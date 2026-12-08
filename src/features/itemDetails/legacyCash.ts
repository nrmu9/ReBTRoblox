import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { ITEM, isReactItemPage, itemContainer } from "@/features/itemDetails/dom"
import { RobuxToCash } from "@/features/robux/robuxToCash"

/** The cash price next to the Robux on the older item page for badges and passes. */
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
