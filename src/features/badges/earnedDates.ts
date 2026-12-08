import { defineFeature, type FeatureContext } from "@/runtime/define"
import { html } from "@/dom/html"
import { find, findAll } from "@/dom/query"
import { awarded } from "@/api/cache"
import { clockFormat } from "@/util/clock"
import { badgeIdOfUrl, earnedDay, earnedTitle } from "@/features/badges/earned"
import { type BadgeId, toUserId, type UserId } from "@/api/ids"

// Links that show together are dated together in one call per 100.
const GATHER_WAIT = 20

// ReBTRoblox's Badges cards, or Roblox's own tiles when the layout is off.
const BADGE_LINKS = ".btr-profile-playerbadges a.card-link, .base-tile > a"
const THUMB = ".card-thumb-container, .base-tile-thumbnail-wrapper"

const DATE_CLASS = "btr-earned-date"
const TITLED = "data-btr-earned-title"
const MUTED_LINE = "content-muted text-body-medium text-truncate-end text-no-wrap"

const clearDate = (link: HTMLAnchorElement) => {
	for (const line of findAll(link, `.${DATE_CLASS}`)) {
		line.remove()
	}

	const thumb = find(link, THUMB)
	if (thumb?.hasAttribute(TITLED)) {
		thumb.removeAttribute(TITLED)
		thumb.removeAttribute("title")
	}
}

const showDate = (link: HTMLAnchorElement, date: string) => {
	const title = earnedTitle(date, clockFormat())
	const line = html`<div class="${MUTED_LINE} ${DATE_CLASS}" title="${title}">
		${earnedDay(date) || "Earned"}
	</div>`
	// Roblox's tile leaves an empty line for details. ReBTRoblox's card has none.
	const meta = find(link, ".base-tile-metadata")

	if (meta) {
		meta.append(line)
	} else {
		const wrap = html`<div class="btr-card-meta padding-top-xsmall ${DATE_CLASS}"></div>`
		wrap.append(line)
		link.append(wrap)
	}

	const thumb = find(link, THUMB)
	if (thumb) {
		thumb.title = title
		thumb.setAttribute(TITLED, "")
	}
}

/** Dates every badge on the profile by when userId earned it. A link reused for another badge is dated again. */
const dateBadgeLinks = (ctx: FeatureContext, userId: UserId) => {
	const datedFor = new WeakMap<HTMLAnchorElement, number | null>()
	const queue = new Map<HTMLAnchorElement, BadgeId>()
	let timer: ReturnType<typeof setTimeout> | undefined

	const flush = async () => {
		const batch = [...queue]
		queue.clear()

		const found = await awarded.getMany(
			userId,
			batch.map(([, badgeId]) => badgeId),
			{ signal: ctx.signal },
		)

		for (const [link, badgeId] of batch) {
			const date = found.get(badgeId)

			if (typeof date === "string" && datedFor.get(link) === badgeId && link.isConnected) {
				clearDate(link)
				showDate(link, date)
			}
		}
	}

	const consider = (link: HTMLAnchorElement) => {
		const badgeId = badgeIdOfUrl(link.getAttribute("href") ?? "")

		if (datedFor.has(link) && datedFor.get(link) === badgeId) {
			return
		}

		datedFor.set(link, badgeId)
		clearDate(link)

		if (badgeId) {
			queue.set(link, badgeId)
			clearTimeout(timer)
			timer = setTimeout(() => void flush(), GATHER_WAIT)
		}
	}

	const hrefs = new MutationObserver((records) => {
		for (const record of records) {
			if (record.target instanceof HTMLAnchorElement) {
				consider(record.target)
			}
		}
	})
	ctx.signal.addEventListener("abort", () => hrefs.disconnect(), { once: true })

	ctx.watch<HTMLAnchorElement>(BADGE_LINKS, (link) => {
		hrefs.observe(link, { attributes: true, attributeFilter: ["href"] })
		consider(link)
	})
}

export const profileBadgeDatesFeature = defineFeature({
	id: "profileBadgeDates",
	settings: "profile.badgeDates",
	pages: "profile",
	live: false,
	run(ctx) {
		const userId = toUserId(Number(ctx.params[0]))

		if (userId > 0) {
			dateBadgeLinks(ctx, userId)
		}
	},
})
