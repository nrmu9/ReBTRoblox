import { defineFeature } from "@/runtime/define"
import { formatNumber, must } from "@/util"
import { ITEM, itemContainer, itemRoute, itemTypeField } from "@/features/itemDetails/dom"
import { assetDetails, badgeDetails, passInfo } from "@/api/cache"
import { req } from "@/dom/query"
import { isInt } from "@/api/check"

/** A Sales row, labelled Awarded on badges. Shown only when there are sales or to whoever can configure the item. */
export const itemSalesFeature = defineFeature({
	id: "itemSales",
	settings: ["itemdetails.enabled", "itemdetails.showSales"],
	pages: "itemdetails",
	live: false,
	async run(ctx) {
		const route = itemRoute(ctx)

		if (!route || route.category === "bundles") {
			return
		}

		const container = await itemContainer(ctx)
		const field = container && (await itemTypeField(ctx, container))

		if (!field) {
			return
		}

		const { category, id } = route
		const row = field.row("Sales")
		must(field.type.parentElement, "type row").after(row)

		const show = (sales?: unknown) => {
			if (typeof sales === "number") {
				req(row, ".btr-row-value").textContent = formatNumber(sales)
			}
			row.style.display = ""
		}

		const hide = () => {
			row.style.display = "none"
		}

		let canConfigure = false

		void ctx.waitFor(ITEM.configure).then((configure) => {
			if (configure) {
				canConfigure = true
				show()
			}
		})

		const showSales = (sales: unknown) => {
			if (isInt(sales) && (canConfigure || sales > 0)) {
				show(sales)
			} else {
				hide()
			}
		}

		if (category === "game-pass") {
			const data = await passInfo.get(id)
			showSales(data?.Sales)
		} else if (category === "badges") {
			req(row, ".text-label").textContent = "Awarded"
			show()

			const awarded = (await badgeDetails.get(id))?.awardedCount

			if (typeof awarded === "number" && Number.isSafeInteger(awarded)) {
				show(awarded)
			} else {
				hide()
			}
		} else {
			const data = await assetDetails.get(id)
			showSales(data?.Sales)
		}
	},
})
