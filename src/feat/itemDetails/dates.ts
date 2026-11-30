import { defineFeature } from "@/core/features/define"
import { query, queryAll } from "@/core/query"
import { clockFormat } from "@/feat/clock"
import { isReactItemPage, itemContainer, itemRoute, itemTypeField } from "@/feat/itemDetails/dom"
import { RobloxApi } from "@/rbx/RobloxApi"

const formatDate = (time: unknown) => new Date(time as string).$format(`MMM DD, YYYY ${clockFormat(true)}`)

// Roblox's own single date row, which ours replace.
const removeRobloxDate = (isReact: boolean) => {
	if (isReact) {
		const label = Array.from(queryAll("#item-details .wait-for-i18n-format-render")).find(
			(x) => !Number.isNaN(Date.parse(x.textContent ?? "")),
		)

		label?.parentElement?.remove()
	} else {
		query("#item-details .date-time-i18n")?.closest(".field-content")?.parentElement?.remove()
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
				created.$req(".btr-row-value").textContent = formatDate(createdAt)
			}
			if (updatedAt) {
				updated.$req(".btr-row-value").textContent = formatDate(updatedAt)
			}
			created.style.display = ""
			updated.style.display = ""
		}

		show()

		const { category, id } = route

		if (category === "game-pass") {
			const data: any = await RobloxApi.gamepasses.getGamepassProductInfo(id)
			show(data.Created, data.Updated)
		} else if (category === "badges") {
			const data: any = await RobloxApi.badges.getBadgeDetails(id)
			show(data.created, data.updated)
		} else {
			const data: any = await RobloxApi.economy.getAssetDetails(id)
			show(data.Created, data.Updated)
		}
	},
})
