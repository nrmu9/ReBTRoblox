import { defineFeature } from "@/runtime/define"
import { itemContainer, itemRoute, itemTypeField } from "@/features/itemDetails/dom"
import { badgeDetails } from "@/api/cache"
import { find, req } from "@/dom/query"
import { badgeStatRows } from "@/features/badges/earned"

/** Won Yesterday and Rarity on a badge's page, after its other stats and before its description. */
export const badgeStatsFeature = defineFeature({
	id: "badgeStats",
	settings: ["itemdetails.enabled", "itemdetails.badgeStats"],
	pages: "itemdetails",
	live: false,
	async run(ctx) {
		const route = itemRoute(ctx)

		if (route?.category !== "badges") {
			return
		}

		const container = await itemContainer(ctx)
		const field = container && (await itemTypeField(ctx, container))
		const details = field && (await badgeDetails.get(route.id))

		if (!field || !details || ctx.signal.aborted) {
			return
		}

		container.classList.add("btr-badge-stats")

		const rows = badgeStatRows(details).map(([label, value]) => {
			const row = field.row(label)
			req(row, ".btr-row-value").textContent = value
			row.style.display = ""
			return row
		})

		// Created, Updated and Awarded go in right after Type, whenever they arrive.
		const description = find(container, "#item-details-description")?.closest(".item-field-container")

		if (description) {
			description.before(...rows)
		} else {
			field.type.parentElement!.after(...rows)
		}
	},
})
