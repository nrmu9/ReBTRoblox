import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { GAME } from "@/features/game/dom"
import { RobuxToCash } from "@/features/robux/robuxToCash"

/** Game passes and developer products sit side by side in the store. */
export const storeCashFeature = defineFeature({
	id: "storeCash",
	settings: "general.robuxToUSDRate",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		if (!RobuxToCash.isEnabled()) {
			return
		}

		const store = await ctx.waitFor(GAME.store)

		if (!store) {
			return
		}

		ctx.watch(
			".text-robux",
			(label) => {
				const robux = Number.parseInt((label.textContent ?? "").replace(/\D/g, ""), 10)

				if (Number.isSafeInteger(robux)) {
					label.after(
						html`<span class="btr-robuxToCash-tile">&nbsp;(${RobuxToCash.convert(robux)})</span>`,
					)
				}
			},
			{ root: store },
		)
	},
})
