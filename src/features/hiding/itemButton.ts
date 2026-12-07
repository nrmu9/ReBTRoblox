import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { itemContainer, itemRoute } from "@/features/itemDetails/dom"
import { flipHidden } from "@/features/hiding/actions"
import type { HideEntry } from "@/features/hiding/rules"
import { isListedHidden, onListsChange } from "@/features/hiding/store"
import { req } from "@/dom/query"

const REPORT = "#item-report-button-frontend"

/** Hide, next to Report under the picture and built like it. */
export const itemHideButtonFeature = defineFeature({
	id: "itemHideButton",
	settings: "general.hiding",
	pages: "itemdetails",
	async run(ctx) {
		const route = itemRoute(ctx)

		if (route?.category !== "catalog" && route?.category !== "bundles") {
			return
		}

		const entry: HideEntry = { kind: route.category === "bundles" ? "bundle" : "asset", id: route.id }
		const container = await itemContainer(ctx)
		const report = container && (await ctx.waitFor<HTMLElement>(REPORT, { root: container }))

		if (!report) {
			return
		}

		const wrap = html`<div class="btr-item-hide">
			<div class="item-report-button">
				<button type="button" class="item-report-button-action">
					<span
						aria-hidden="true"
						class="grow-0 shrink-0 basis-auto icon btr-icon-hide size-[var(--icon-size-large)]"
					></span>
					<span class="item-report-button-text"></span>
				</button>
			</div>
		</div>`

		const button = req<HTMLButtonElement>(wrap, "button")

		const update = () => {
			const hidden = isListedHidden(entry)
			req(wrap, ".item-report-button-text").textContent = hidden ? "Unhide" : "Hide"
			button.title = hidden
				? "Show this item in the Marketplace again"
				: "Hide this item from the Marketplace"
		}

		ctx.on(button, "click", () => {
			const name = container.querySelector(".item-details-name-row h1")?.textContent?.trim()
			flipHidden(entry, name || "This item")
		})

		const stop = onListsChange(update)
		ctx.signal.addEventListener(
			"abort",
			() => {
				stop()
				wrap.remove()
			},
			{ once: true },
		)

		update()
		report.after(wrap)
	},
})
