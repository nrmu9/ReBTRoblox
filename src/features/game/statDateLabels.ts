import { defineFeature, type FeatureContext } from "@/runtime/define"
import { dateSince, looksLikeDate, dateFormat } from "@/util/date"
import { clockFormat } from "@/util/clock"
import { GAME, routePlaceId } from "@/features/game/dom"
import { showStatDate } from "@/features/game/statDates"
import { RobloxApi } from "@/api/RobloxApi"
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

const fullDate = (value: string) => dateFormat(new Date(value), `M/D/YYYY ${clockFormat(true)} (T)`)

/** Created and Updated get their time on hover, or become exact dates. */
export const statDatesFeature = defineFeature({
	id: "statDates",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const page = await ctx.waitFor<HTMLElement>(GAME.page)
		const details = page && (await RobloxApi.economy.getAssetDetails(routePlaceId(ctx)))
		const updated = field(details, "Updated")

		if (!page || !updated || ctx.signal.aborted) {
			return
		}

		const data = { Created: String(field(details, "Created")), Updated: String(updated) }

		const exact = ctx.settings.get("gamedetails.exactDates")

		// Told apart by value, as labels are localized; Created (signed in only) precedes Updated.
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
			(label) => {
				if (exact) {
					showStatDate(label, data.Created)
				} else {
					label.title = fullDate(data.Created)
				}
			},
		)

		watchStat(
			ctx,
			stats,
			(label) => dateStats(label).at(-1) === label,
			(label) => {
				if (exact) {
					showStatDate(label, data.Updated)
					return
				}

				label.classList.remove("date-time-i18n") // Otherwise roblox rewrites the label
				label.title = fullDate(data.Updated)
				label.textContent = dateSince(data.Updated)
			},
		)
	},
})
