import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { isId } from "@/platform/pageInput"
import { flipBookmark, isBookmarked, onBookmarksChange } from "@/features/bookmarks/store"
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
					</div>
				</div>
			</li>`

			const toggle = req<HTMLAnchorElement>(item, ".btr-bookmark-toggle")
			const name = (meta.dataset["placeName"] ?? "").trim()

			const show = () => {
				const saved = isBookmarked(universeId)
				toggle.setAttribute("aria-pressed", String(saved))
				toggle.title = saved
					? "Remove from your Bookmarks row on Home"
					: "Add to your Bookmarks row on Home"
				req(toggle, ".btr-bookmark-icon").classList.toggle("btr-bookmarked", saved)
			}

			const flip = () => {
				flipBookmark({ universeId, rootPlaceId, name })
			}

			on(toggle, "click", flip)
			on(toggle, "keydown", (ev: KeyboardEvent) => {
				if (ev.key === "Enter" || ev.key === " ") {
					ev.preventDefault()
					flip()
				}
			})

			row.classList.add("btr-has-bookmark")
			follow.after(item)
			show()

			const stop = onBookmarksChange(show)
			signal.addEventListener(
				"abort",
				() => {
					stop()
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
