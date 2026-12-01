import { defineFeature, type FeatureContext } from "@/runtime/define"
import { html } from "@/dom/html"
import { button } from "@/ui/button"
import { clockFormat } from "@/util/clock"
import { GAME } from "@/features/game/dom"
import { api, orNull } from "@/api"
import { loggedInUserPromise } from "@/runtime/user"
import { dateSince, dateFormat } from "@/util/date"
import { on } from "@/dom/events"
import { req, findAll, find } from "@/dom/query"
import { delay } from "@/util/delay"

// The game's badge list: links, room for long descriptions, compact stats and which you own.

const badgeContainer = async (ctx: FeatureContext): Promise<HTMLElement | null> => {
	const page = await ctx.waitFor<HTMLElement>(GAME.page)
	return page && ctx.waitFor<HTMLElement>(GAME.badges, { root: page })
}

/** Every list, as badge sorting adds one of its own. */
const watchRows = (ctx: FeatureContext, badges: HTMLElement, fn: (row: HTMLElement) => void) =>
	ctx.watch<HTMLElement>(GAME.badgeRow, fn, { root: badges })

const badgeUrl = (row: HTMLElement) => req<HTMLAnchorElement>(row, ".badge-image>a").href

const badgeIdOf = (row: HTMLElement): number | null => {
	const id = find<HTMLAnchorElement>(row, ".badge-image>a")?.href.match(
		/(?:catalog|badges)\/(\d+)(?:[/?#]|$)/,
	)?.[1]
	return id ? +id : null
}

const addSeeMore = (row: HTMLElement) => {
	const desc = req(row, "p.para-overflow")
	desc.classList.add("btr-desc-content")
	desc.classList.remove("para-overflow")

	if (desc.scrollHeight <= desc.clientHeight) {
		return
	}

	desc.classList.add("btr-desc-overflow")

	const moreBtn = html`<span class="btr-badge-more text-link cursor-pointer">See More</span>`
	desc.after(moreBtn)

	on(moreBtn, "click", () => {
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
			const label = req(row, ".badge-name")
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
			for (const valueLabel of findAll(row, ".badge-stats-container .badge-stats-info")) {
				const rarity = valueLabel.textContent.match(RARITY)
				if (rarity) {
					// Roblox rounds to one place, so a rare badge many have won reads 0.0%.
					valueLabel.textContent = rarity[1] === "0.0%" ? "<0.1%" : (rarity[1] ?? null)
					valueLabel.title = rarity[2] ?? ""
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

/** When each badge was awarded to you, or null for one you don't have, as last asked on this page. */
const awarded = new Map<number, string | null>()

// Roblox allows 10 awarded dates calls a minute, which See More and sorting can use up.
const RETRY_WAITS = [10e3, 30e3, 60e3]

const askAwarded = async (userId: number, badgeIds: number[], signal: AbortSignal) => {
	for (let tried = 0; ; tried++) {
		const entries = await orNull(api.badges.awardedDates({ userId, badgeIds }))
		const wait = RETRY_WAITS[tried]

		if (entries || wait === undefined || signal.aborted) {
			return entries
		}

		await delay(wait, signal).catch(() => {})
	}
}

const markOwned = (row: HTMLElement, date: string | null) => {
	row.classList.toggle("btr-notowned", date === null)
	find(row, ".btr-unlock-date")?.remove()

	if (date !== null) {
		const awardedDate = new Date(date)
		find(row, ".badge-data-container")?.append(
			html` <span class="btr-unlock-date" title="${dateSince(awardedDate)}">
				Unlocked ${dateFormat(awardedDate, `MMM D, YYYY, ${clockFormat()}`)}
			</span>`,
		)
	}
}

/** Rows stay as they are until Roblox answers, so a failed call never greys out badges you have. */
const showOwned = async (list: QueuedBadge[], signal: AbortSignal, fresh = false) => {
	const userId = await loggedInUserPromise

	if (userId <= 0) {
		return
	}

	const ask = [...new Set(list.map((x) => x.badgeId).filter((id) => fresh || !awarded.has(id)))]

	if (ask.length) {
		const entries = await askAwarded(userId, ask, signal)

		if (!entries) {
			return
		}

		for (const id of ask) {
			awarded.set(id, entries.find((x) => x.badgeId === id)?.awardedDate ?? null)
		}
	}

	for (const { row, badgeId } of list) {
		const date = awarded.get(badgeId)

		if (date !== undefined) {
			markOwned(row, date)
		}
	}
}

const refreshButton = (badges: HTMLElement, signal: AbortSignal) => {
	const refresh = button({ label: "Refresh", size: "small", className: "btr-badge-refresh" })

	on(refresh, "click", () => {
		if (refresh.getAttribute("disabled")) {
			return
		}

		const list: QueuedBadge[] = []

		for (const row of findAll(badges, ".badge-row")) {
			const badgeId = badgeIdOf(row)

			if (badgeId) {
				list.push({ row, badgeId })
			}
		}

		if (!list.length) {
			return
		}

		refresh.setAttribute("disabled", "")
		void showOwned(list, signal, true).finally(() => refresh.removeAttribute("disabled"))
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

		watchRows(ctx, badges, (row) => {
			const badgeId = badgeIdOf(row)

			if (!badgeId) {
				return
			}

			queue.push({ row, badgeId })
			clearTimeout(timer)
			timer = setTimeout(() => void showOwned(queue.splice(0, queue.length), ctx.signal), BATCH_WAIT)
		})

		// The rebuilt badges list uses h3.
		ctx.watch(
			".container-header h2, .container-header h3",
			(header) => header.after(refreshButton(badges, ctx.signal)),
			{ root: badges, once: true },
		)
	},
})
