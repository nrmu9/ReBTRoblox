import { defineFeature } from "@/runtime/define"
import { field as fieldOf } from "@/api/check"
import { findAll, find, req } from "@/dom/query"
import { clockFormat } from "@/util/clock"
import { isReactItemPage, itemContainer, itemRoute, itemTypeField } from "@/features/itemDetails/dom"
import { RobloxApi } from "@/api/RobloxApi"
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
		field.type.parentElement!.after(created, updated)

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
			const data = await RobloxApi.gamepasses.getGamepassProductInfo(id)
			show(fieldOf(data, "Created"), fieldOf(data, "Updated"))
		} else if (category === "badges") {
			const data = await RobloxApi.badges.getBadgeDetails(id)
			show(fieldOf(data, "created"), fieldOf(data, "updated"))
		} else {
			const data = await RobloxApi.economy.getAssetDetails(id)
			show(fieldOf(data, "Created"), fieldOf(data, "Updated"))
		}
	},
})
