import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { isId } from "@/platform/pageInput"
import { bookmarkAction, listsHolding, type Bookmark } from "@/features/bookmarks/list"
import { openListMenu } from "@/features/bookmarks/listMenu"
import { flipBookmark, getBookmarkLists, onBookmarksChange } from "@/features/bookmarks/store"
import { closeMenu, type Menu } from "@/ui/menu"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

// Sits with Favorite and Notify, built from the same markup so it takes their style.

export const addBookmarkButton = (signal: AbortSignal): void => {
	watch(
		".favorite-follow-vote-share .game-follow-button-container",
		(follow) => {
			const meta = document.querySelector<HTMLElement>("#game-detail-meta-data")
			const universeId = Number(meta?.dataset["universeId"])
			const rootPlaceId = Number(meta?.dataset["rootPlaceId"])
			const row = follow.parentElement

			if (
				!meta ||
				!row ||
				!isId(universeId) ||
				!isId(rootPlaceId) ||
				row.querySelector(".btr-bookmark-item")
			) {
				return
			}

			const item = html`<li class="btr-bookmark-item">
				<div class="tooltip-container">
					<div class="btr-bookmark-button">
						<a class="btr-bookmark-toggle" role="button" tabindex="0">
							<div class="btr-bookmark-icon"></div>
							<div class="icon-label">Bookmark</div>
						</a>
						<button
							type="button"
							class="btr-bookmark-lists"
							aria-haspopup="menu"
							aria-expanded="false"
							aria-label="Bookmark lists"
							title="Choose lists"
						>
							<span
								class="icon icon-regular-chevron-large-down size-400"
								aria-hidden="true"
							></span>
						</button>
					</div>
				</div>
			</li>`

			const toggle = req<HTMLAnchorElement>(item, ".btr-bookmark-toggle")
			const pick = req<HTMLButtonElement>(item, ".btr-bookmark-lists")
			const game: Bookmark = { universeId, rootPlaceId, name: (meta.dataset["placeName"] ?? "").trim() }
			let open: Menu | null = null

			const current = () => {
				const lists = getBookmarkLists()
				return bookmarkAction(
					lists.map((list) => list.name),
					listsHolding(lists, universeId).map((list) => list.name),
				)
			}

			const show = () => {
				const { action, title } = current()
				toggle.setAttribute("aria-pressed", String(action !== "add"))
				toggle.title = title
				req(toggle, ".btr-bookmark-icon").classList.toggle("btr-bookmarked", action !== "add")
			}

			const openMenu = (anchor: HTMLElement) => {
				if (open) {
					closeMenu()
					return
				}

				open = openListMenu(anchor, game, () => (open = null))
			}

			const press = () => {
				if (current().action === "pick") {
					openMenu(toggle)
				} else {
					flipBookmark(game)
				}
			}

			on(toggle, "click", press)
			on(toggle, "keydown", (ev: KeyboardEvent) => {
				if (ev.key === "Enter" || ev.key === " ") {
					ev.preventDefault()
					press()
				}
			})
			on(pick, "click", () => openMenu(pick))

			row.classList.add("btr-has-bookmark")
			follow.after(item)
			show()

			const stop = onBookmarksChange(show)
			signal.addEventListener(
				"abort",
				() => {
					stop()
					open?.close()
					item.remove()
					row.classList.remove("btr-has-bookmark")
				},
				{ once: true },
			)
		},
		{ signal },
	)
}

export const gameBookmarkFeature = defineFeature({
	id: "gameBookmark",
	settings: "general.bookmarks",
	pages: "gamedetails",
	run: ({ signal }) => addBookmarkButton(signal),
})
