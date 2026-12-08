import { defineFeature } from "@/runtime/define"
import { findAll, find, req } from "@/dom/query"
import { must } from "@/util"
import { clockFormat } from "@/util/clock"
import { isReactItemPage, itemContainer, itemRoute, itemTypeField } from "@/features/itemDetails/dom"
import { assetDetails, badgeDetails, passInfo } from "@/api/cache"
import { dateFormat } from "@/util/date"

const formatDate = (time: unknown) =>
	dateFormat(new Date(time as string), `MMM DD, YYYY ${clockFormat(true)}`)

// Roblox's own single date row, which ours replace.
const removeRobloxDate = (isReact: boolean) => {
	if (isReact) {
		const label = Array.from(findAll(document, "#item-details .wait-for-i18n-format-render")).find(
			(x) => !Number.isNaN(Date.parse(x.textContent ?? "")),
		)

		label?.parentElement?.remove()
	} else {
		find(document, "#item-details .date-time-i18n")?.closest(".field-content")?.parentElement?.remove()
	}
}

/** Created and Updated rows in place of Roblox's one date. */
export const itemDatesFeature = defineFeature({
	id: "itemDates",
	settings: ["itemdetails.enabled", "itemdetails.showCreatedAndUpdated"],
	pages: "itemdetails",
	live: false,
	async run(ctx) {
		const route = itemRoute(ctx)

		if (!route || route.category === "bundles") {
			return
		}

		const container = await itemContainer(ctx)
		const field = container && (await itemTypeField(ctx, container))

		if (!container || !field) {
			return
		}

		removeRobloxDate(isReactItemPage(container))

		const created = field.row("Created")
		const updated = field.row("Updated")
		must(field.type.parentElement, "type row").after(created, updated)

		const show = (createdAt?: unknown, updatedAt?: unknown) => {
			if (createdAt) {
				req(created, ".btr-row-value").textContent = formatDate(createdAt)
			}
			if (updatedAt) {
				req(updated, ".btr-row-value").textContent = formatDate(updatedAt)
			}
			created.style.display = ""
			updated.style.display = ""
		}

		show()

		const { category, id } = route

		if (category === "game-pass") {
			const data = await passInfo.get(id)
			show(data?.Created, data?.Updated)
		} else if (category === "badges") {
			const data = await badgeDetails.get(id)
			show(data?.created, data?.updated)
		} else {
			const data = await assetDetails.get(id)
			show(data?.Created, data?.Updated)
		}
	},
})
