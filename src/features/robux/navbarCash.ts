import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { RobuxToCash } from "@/features/robux/robuxToCash"
import { find } from "@/dom/query"

/** Roblox's React robux amounts, converted in the page world. */
export const reactRobuxToCashFeature = defineFeature({
	id: "reactRobuxToCash",
	pages: "www",
	live: false,
	run() {
		if (RobuxToCash.isEnabled()) {
			injectScript.call("initReactRobuxToCash")
		}
	},
})

/** The balance in the top bar's robux menu, with its cash value under it. */
export const navbarRobuxCashFeature = defineFeature({
	id: "navbarRobuxCash",
	pages: "www",
	async run(ctx) {
		const navbar = await ctx.waitFor<HTMLElement>("body #navbar-robux")

		if (!navbar) {
			return
		}

		ctx.watch<HTMLElement>(
			"#buy-robux-popover",
			(popover) => {
				const bal = find(popover, "#nav-robux-balance")
				if (!bal) {
					return
				}

				const span = html`<span
					style="display:block;opacity:0.75;font-size:small;font-weight:500;"
				></span>`
				let lastText: string | undefined

				const update = () => {
					if (!RobuxToCash.isEnabled()) {
						span.remove()
						return
					}

					const text = bal.firstChild?.textContent
					if (lastText === text) {
						return
					}

					lastText = text ?? undefined

					const amt = parseInt((text ?? "").replace(/\D/g, ""), 10)
					if (!Number.isSafeInteger(amt)) {
						return
					}

					span.textContent = RobuxToCash.convert(amt)
					bal.append(span)
					bal.style.flexDirection = "column"
				}

				ctx.observe(bal, { childList: true }, update)
				update()

				// A new rate changes the cash for the same balance, so it is redrawn.
				const redraw = () => {
					lastText = undefined
					update()
				}

				ctx.onSettingChange("general.robuxToUSDRate", redraw)
				ctx.onSettingChange("general.robuxToCashCustom", redraw)
			},
			{ root: navbar },
		)
	},
})
