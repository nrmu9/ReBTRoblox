import { defineFeature, type FeatureContext } from "@/runtime/define"
import { looksLikeDate } from "@/util/date"
import { GAME, routePlaceId } from "@/features/game/dom"
import { setStatDate } from "@/features/game/statDates"
import { assetDetails } from "@/api/cache"
import { findAll } from "@/dom/query"
import { field } from "@/api/check"

const STAT = ".game-stat .text-lead"

/** The first stat passing test, checked as each one appears. */
const watchStat = (
	ctx: FeatureContext,
	stats: HTMLElement,
	test: (label: HTMLElement) => boolean,
	fn: (label: HTMLElement) => void,
) => {
	let found = false

	ctx.watch<HTMLElement>(
		STAT,
		(label) => {
			if (!found && test(label)) {
				found = true
				fn(label)
			}
		},
		{ root: stats },
	)
}

/** Created and Updated get their time on hover, or become exact dates. */
export const statDatesFeature = defineFeature({
	id: "statDates",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const page = await ctx.waitFor<HTMLElement>(GAME.page)
		const details = page && (await assetDetails.get(routePlaceId(ctx)))
		const updated = field(details, "Updated")

		if (!page || !updated || ctx.signal.aborted) {
			return
		}

		const data = { Created: String(field(details, "Created")), Updated: String(updated) }

		const exact = ctx.settings.get("gamedetails.exactDates")

		// Told apart by value since labels are localized. Created only shows when signed in and comes before Updated.
		// Array.prototype.filter, as Firefox content scripts can't iterate page DOM lists.
		const dateStats = (lead: HTMLElement): HTMLElement[] =>
			Array.prototype.filter.call(
				findAll(lead.closest(GAME.statLists) ?? page, STAT),
				(stat: HTMLElement) => !!stat.dataset["btrStatDate"] || looksLikeDate(stat.textContent ?? ""),
			)

		const stats = await ctx.waitFor<HTMLElement>(GAME.statLists, { root: page })

		if (!stats) {
			return
		}

		watchStat(
			ctx,
			stats,
			(label) => {
				const dates = dateStats(label)
				return dates.length === 2 && dates[0] === label
			},
			(label) => setStatDate(label, "Created", data.Created, exact),
		)

		watchStat(
			ctx,
			stats,
			(label) => dateStats(label).at(-1) === label,
			(label) => setStatDate(label, "Updated", data.Updated, exact),
		)
	},
})
