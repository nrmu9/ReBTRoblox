import { defineFeature } from "@/core/features/define"
import { formatNumber } from "@/core/util"
import { ITEM, itemContainer, itemRoute, itemTypeField } from "@/feat/itemDetails/dom"
import { RobloxApi } from "@/rbx/RobloxApi"
import { req } from "@/core/query"

/** A Sales row (Awarded on badges); only shown with sales, or to whoever can configure the item. */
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
		field.type.parentElement!.after(row)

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
			if (Number.isSafeInteger(sales) && (canConfigure || (sales as number) > 0)) {
				show(sales)
			} else {
				hide()
			}
		}

		if (category === "game-pass") {
			const data: any = await RobloxApi.gamepasses.getGamepassProductInfo(id)
			showSales(data?.Sales)
		} else if (category === "badges") {
			req(row, ".text-label").textContent = "Awarded"
			show()

			const data: any = await RobloxApi.badges.getBadgeDetails(id)
			const awarded = data?.statistics?.awardedCount

			if (Number.isSafeInteger(awarded)) {
				show(awarded)
			} else {
				hide()
			}
		} else {
			const data: any = await RobloxApi.economy.getAssetDetails(id)
			showSales(data?.Sales)
		}
	},
})
