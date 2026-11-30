import { defineFeature, type FeatureContext } from "@/core/features/define"
import { html } from "@/core/html"
import { clockFormat } from "@/feat/clock"
import { GAME } from "@/feat/game/dom"
import { loggedInUserPromise } from "@/pages/common"
import { RobloxApi } from "@/rbx/RobloxApi"

// The game's badge list: links, room for long descriptions, compact stats and which you own.

const badgeContainer = async (ctx: FeatureContext): Promise<HTMLElement | null> => {
	const page = await ctx.waitFor<HTMLElement>(GAME.page)
	return page && ctx.waitFor<HTMLElement>(GAME.badges, { root: page })
}

/** Every list, as badge sorting adds one of its own. */
const watchRows = (ctx: FeatureContext, badges: HTMLElement, fn: (row: HTMLElement) => void) =>
	ctx.watch<HTMLElement>(GAME.badgeRow, fn, { root: badges })

const badgeUrl = (row: HTMLElement) => row.$req<HTMLAnchorElement>(".badge-image>a").href

const badgeIdOf = (row: HTMLElement): number | null => {
	const match = badgeUrl(row).match(/(?:catalog|badges)\/(\d+)\//)
	return match ? +match[1] : null
}

const addSeeMore = (row: HTMLElement) => {
	const desc = row.$req("p.para-overflow")
	desc.classList.add("btr-desc-content")
	desc.classList.remove("para-overflow")

	if (desc.scrollHeight <= desc.clientHeight) {
		return
	}

	desc.classList.add("btr-desc-overflow")

	const moreBtn = html`<span class="btr-badge-more text-link cursor-pointer">See More</span>`
	desc.after(moreBtn)

	moreBtn.$on("click", () => {
		const open = !desc.classList.contains("btr-desc-open")
		desc.classList.toggle("btr-desc-open", open)
		moreBtn.textContent = open ? `See Less` : `See More`
	})
}

export const badgeRowsFeature = defineFeature({
	id: "badgeRows",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const badges = await badgeContainer(ctx)

		if (!badges) {
			return
		}

		badges.classList.add("btr-badges-container")

		watchRows(ctx, badges, (row) => {
			const label = row.$req(".badge-name")
			label.replaceChildren(
				html<HTMLAnchorElement>`<a href="${badgeUrl(row)}">${label.textContent}</a>`,
			)
			addSeeMore(row)
		})
	},
})

const RARITY = /^\s*(\d+\.\d+%)\s*\((.*)\)\s*$/
const COUNT = /^\d+$/

export const compactBadgeStatsFeature = defineFeature({
	id: "compactBadgeStats",
	settings: ["gamedetails.enabled", "gamedetails.compactBadgeStats"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const badges = await badgeContainer(ctx)

		if (!badges) {
			return
		}

		badges.classList.add("btr-compact-stats")

		watchRows(ctx, badges, (row) => {
			for (const valueLabel of row.$findAll(".badge-stats-container .badge-stats-info")) {
				const rarity = valueLabel.textContent.match(RARITY)
				if (rarity) {
					valueLabel.textContent = rarity[1]
					valueLabel.title = rarity[2]
				}

				const count = valueLabel.textContent.match(COUNT)
				if (count) {
					valueLabel.textContent = Intl.NumberFormat().format(+count)
				}
			}
		})
	},
})

interface QueuedBadge {
	row: HTMLElement
	badgeId: number
}

const showOwned = async (list: QueuedBadge[]) => {
	const userId = await loggedInUserPromise
	const json = await RobloxApi.badges.getAwardedDates(
		userId,
		list.map((x) => x.badgeId),
	)

	if (!json?.data) {
		return
	}

	for (const { row, badgeId } of list) {
		const entry = json.data.find((x: any) => x.badgeId === badgeId)

		row.classList.toggle("btr-notowned", !entry)
		row.$find(".btr-unlock-date")?.remove()

		if (entry) {
			const awardedDate = new Date(entry.awardedDate)
			row.$find(".badge-data-container")?.append(
				html` <span class="btr-unlock-date" title="${awardedDate.$since()}">
					Unlocked ${awardedDate.$format(`MMM D, YYYY, ${clockFormat()}`)}
				</span>`,
			)
		}
	}
}

const refreshButton = (badges: HTMLElement, queue: QueuedBadge[], update: () => Promise<void>) => {
	const refresh = html<HTMLButtonElement>`<button
		type="button"
		class="btn-more rbx-refresh refresh-link-icon btn-control-xs btn-min-width"
	>
		Refresh
	</button>`

	refresh.$on("click", () => {
		if (refresh.getAttribute("disabled")) {
			return
		}

		queue.splice(0, queue.length)

		for (const row of badges.$findAll(".badge-row")) {
			const badgeId = badgeIdOf(row)

			if (badgeId) {
				queue.push({ row, badgeId })
			}
		}

		if (!queue.length) {
			return
		}

		refresh.setAttribute("disabled", "")
		void update().finally(() => refresh.removeAttribute("disabled"))
	})

	return refresh
}

/** Batches the rows that came in together into one awarded dates call. */
const BATCH_WAIT = 10

export const badgeOwnedFeature = defineFeature({
	id: "badgeOwned",
	settings: ["gamedetails.enabled", "gamedetails.showBadgeOwned"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const badges = await badgeContainer(ctx)

		if (!badges) {
			return
		}

		const queue: QueuedBadge[] = []
		let timer: ReturnType<typeof setTimeout> | undefined
		const update = () => showOwned(queue.splice(0, queue.length))

		watchRows(ctx, badges, (row) => {
			const badgeId = badgeIdOf(row)

			if (!badgeId) {
				return
			}

			queue.push({ row, badgeId })
			clearTimeout(timer)
			timer = setTimeout(() => void update(), BATCH_WAIT)
			row.classList.add("btr-notowned")
		})

		// The rebuilt badges list uses h3.
		ctx.watch(
			".container-header h2, .container-header h3",
			(header) => header.after(refreshButton(badges, queue, update)),
			{ root: badges, once: true },
		)
	},
})
