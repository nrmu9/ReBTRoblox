import { defineFeature } from "@/runtime/define"
import { listIdOfTopic } from "@/features/bookmarks/rowKeys"
import { getBookmarkLists, onBookmarksChange } from "@/features/bookmarks/store"

// The rows are drawn from Roblox's own answer, so a removed game or list is only hidden until the next visit.

const CARD = 'a.game-card-link[href*="gameSetTypeId="]'

const universeIdOf = (link: HTMLAnchorElement) =>
	Number(link.id || new URL(link.href, location.href).searchParams.get("universeId"))

const listIdOf = (link: HTMLAnchorElement) =>
	listIdOfTopic(Number(new URL(link.href, location.href).searchParams.get("gameSetTypeId")))

/** Returns the stop. */
export const syncBookmarkRows = (): (() => void) =>
	onBookmarksChange(() => {
		const saved = new Map(
			getBookmarkLists().map((list) => [list.id, new Set(list.games.map((game) => game.universeId))]),
		)
		const left = new Map<Element, number>()

		const links = document.querySelectorAll<HTMLAnchorElement>(CARD)

		for (let i = 0; i < links.length; i++) {
			const link = links[i]!
			const listId = listIdOf(link)

			if (listId === null) {
				continue
			}

			const kept = !!saved.get(listId)?.has(universeIdOf(link))
			const row = link.closest(".game-sort-carousel-wrapper")
			link.closest("li, [data-testid='game-tile']")?.classList.toggle("btr-bookmark-removed", !kept)

			if (row) {
				left.set(row, (left.get(row) ?? 0) + (kept ? 1 : 0))
			}
		}

		for (const [row, count] of left) {
			row.classList.toggle("btr-bookmark-removed", count === 0)
		}
	})

/** Home's bookmark rows, drawn in the page world and kept in step with removals here. */
export const homeBookmarkRowFeature = defineFeature({
	id: "homeBookmarkRow",
	pages: "home",
	page: { name: "bookmarksRow", eager: true },
	live: false,
	run({ signal }) {
		signal.addEventListener("abort", syncBookmarkRows(), { once: true })
	},
})
