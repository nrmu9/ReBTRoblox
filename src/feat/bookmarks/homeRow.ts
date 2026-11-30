import { defineFeature } from "@/core/features/define"
import { BOOKMARKS_TOPIC_ID } from "@/feat/bookmarks/list"
import { getBookmarks, onBookmarksChange } from "@/feat/bookmarks/store"

// The row is drawn from Roblox's own answer, so a removed game is only hidden until the next visit.

const CARD = `a.game-card-link[href*="gameSetTypeId=${BOOKMARKS_TOPIC_ID}"]`

const universeIdOf = (link: HTMLAnchorElement) =>
	Number(link.id || new URL(link.href, location.href).searchParams.get("universeId"))

/** Returns the stop. */
export const syncBookmarkRow = (): (() => void) =>
	onBookmarksChange(() => {
		const saved = new Set(getBookmarks().map((game) => game.universeId))
		let row: Element | null = null
		let left = 0

		for (const link of document.querySelectorAll<HTMLAnchorElement>(CARD)) {
			const kept = saved.has(universeIdOf(link))
			link.closest("li, [data-testid='game-tile']")?.classList.toggle("btr-bookmark-removed", !kept)
			row ??= link.closest(".game-sort-carousel-wrapper")
			left += kept ? 1 : 0
		}

		row?.classList.toggle("btr-bookmark-removed", left === 0)
	})

/** Home's Bookmarks row, drawn in the page world and kept in step with removals here. */
export const homeBookmarkRowFeature = defineFeature({
	id: "homeBookmarkRow",
	settings: "general.bookmarks",
	pages: "home",
	page: { name: "bookmarksRow", eager: true },
	live: false,
	run({ signal }) {
		signal.addEventListener("abort", syncBookmarkRow(), { once: true })
	},
})
