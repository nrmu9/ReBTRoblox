import { html } from "@/dom/html"
import {
	MOST_BOOKMARKS,
	MOST_LISTS,
	moveBookmark,
	orderLists,
	renameList,
	setBookmarked,
	totalBookmarks,
	type BookmarkList,
} from "@/features/bookmarks/list"
import { askListName } from "@/features/bookmarks/nameDialog"
import {
	addBookmarkList,
	getBookmarkLists,
	onBookmarksChange,
	removeBookmarkList,
	saveBookmarkLists,
} from "@/features/bookmarks/store"
import { gripIcon, sortable } from "@/features/settingsPanel/navigation"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { confirmClick } from "@/features/settingsPanel/rows"
import { closeMenu, menu, menuItem } from "@/ui/menu"
import { on } from "@/dom/events"
import { find, req } from "@/dom/query"

/** Placeholder, replaced by addBookmarkLists. */
export const bookmarkListsRow = () => [
	html`<p class="btr-exp-intro">
		The bookmark on a game's page adds to the first list, and the arrow beside it picks others. You can
		have up to ${MOST_LISTS} lists and ${MOST_BOOKMARKS} bookmarks in all, so they fit in Sync Settings.
	</p>`,
	html`<div class="btr-settings-bookmark-lists"></div>`,
]

const gameCount = (list: BookmarkList) =>
	list.games.length === 1
		? "1 game"
		: list.games.length
			? `${list.games.length} games`
			: "Empty, so not on Home"

export const addBookmarkLists = (modal: OpenSettingsModal) => {
	const placeholder = find(modal.settingsDiv, ".btr-settings-bookmark-lists")

	if (!placeholder) {
		return
	}

	const card = html`<div class="btr-setting-card btr-bookmark-lists">
		<div class="btr-setting-row" data-search="bookmark lists list new rename delete remove games">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Bookmark Lists</span>
				<span class="btr-setting-desc"></span>
			</div>
			<button type="button" class="btr-settings-button btr-bookmark-lists-new">New list</button>
		</div>
		<ol class="btr-nav-list"></ol>
	</div>`
	placeholder.replaceWith(card)

	const head = req(card, ".btr-setting-row")
	const newButton = req<HTMLButtonElement>(card, ".btr-bookmark-lists-new")
	const listElem = req(card, ".btr-nav-list")
	const expanded = new Set<number>()

	// Saving redraws the list, so the moved row's handle gets the focus back.
	let focusKey: string | null = null

	const update = (change: (lists: readonly BookmarkList[]) => BookmarkList[]) =>
		saveBookmarkLists(change(getBookmarkLists()))

	const moveMenu = (anchor: HTMLElement, list: BookmarkList, universeId: number) => {
		const others = getBookmarkLists().filter((other) => other.id !== list.id)

		menu(
			anchor,
			others.map((other) =>
				menuItem({
					label: other.name,
					onSelect: () => {
						closeMenu()
						update((lists) => moveBookmark(lists, list.id, other.id, universeId))
					},
				}),
			),
			{ label: "Move to", className: "btr-bookmark-menu" },
		)
	}

	const gameRows = (list: BookmarkList, canMove: boolean) => {
		const games = html`<ul class="btr-bookmark-games"></ul>`

		if (!list.games.length) {
			games.append(
				html`<li class="btr-bookmark-game btr-nav-note">
					Bookmark a game from its page or its hover buttons to add it here
				</li>`,
			)
		}

		for (const game of list.games) {
			const row = html`<li class="btr-bookmark-game">
				<a class="btr-bookmark-game-name" href="/games/${game.rootPlaceId}"
					>${game.name || `Game ${game.universeId}`}</a
				>
				<button type="button" class="btr-settings-button btr-bookmark-game-move" aria-haspopup="menu">
					Move
				</button>
				<button type="button" class="btr-settings-button btr-bookmark-game-remove">Remove</button>
			</li>`

			const move = req<HTMLButtonElement>(row, ".btr-bookmark-game-move")
			move.hidden = !canMove
			move.setAttribute("aria-label", `Move ${game.name} to another list`)
			on(move, "click", () => moveMenu(move, list, game.universeId))

			const remove = req<HTMLButtonElement>(row, ".btr-bookmark-game-remove")
			remove.setAttribute("aria-label", `Remove ${game.name} from ${list.name}`)
			on(remove, "click", () => update((lists) => setBookmarked(lists, list.id, game, false)))

			games.append(row)
		}

		return games
	}

	const listRow = (list: BookmarkList, lists: readonly BookmarkList[]) => {
		const open = expanded.has(list.id)
		const item = html`<li class="btr-nav-item btr-bookmark-list">
			<button type="button" class="btr-nav-grip"></button>
			<button type="button" class="btr-nav-text btr-bookmark-list-open">
				<span class="btr-nav-name">${list.name}</span>
				<span class="btr-nav-note">${gameCount(list)}</span>
			</button>
			<button type="button" class="btr-settings-button btr-bookmark-list-rename">Rename</button>
			<button
				type="button"
				class="btr-settings-button btr-settings-button-alert btr-bookmark-list-delete"
			>
				Delete
			</button>
		</li>`

		item.dataset["key"] = String(list.id)

		const grip = req<HTMLButtonElement>(item, ".btr-nav-grip")
		grip.append(gripIcon())
		grip.setAttribute("aria-label", `Move ${list.name}: drag, or use the up and down arrow keys`)
		grip.title = "Drag to move"
		grip.hidden = lists.length < 2

		const toggle = req<HTMLButtonElement>(item, ".btr-bookmark-list-open")
		toggle.setAttribute("aria-expanded", String(open))
		toggle.title = open ? "Hide games" : "Show games"
		on(toggle, "click", () => {
			if (!expanded.delete(list.id)) {
				expanded.add(list.id)
			}

			render()
		})

		on(req(item, ".btr-bookmark-list-rename"), "click", async () => {
			const name = await askListName({ title: "Rename list", value: list.name, confirm: "Rename" })

			if (name) {
				update((now) => renameList(now, list.id, name))
			}
		})

		const remove = req<HTMLButtonElement>(item, ".btr-bookmark-list-delete")
		remove.hidden = lists.length < 2 && !list.games.length
		remove.title = "Click twice to delete the list. Its games stay in any other list they're in"
		confirmClick(remove, () => {
			expanded.delete(list.id)
			removeBookmarkList(list.id)
		})

		if (open) {
			item.append(gameRows(list, lists.length > 1))
		}

		return item
	}

	const render = () => {
		const lists = getBookmarkLists()
		const total = totalBookmarks(lists)

		req(head, ".btr-setting-desc").textContent =
			`${lists.length} of ${MOST_LISTS} lists, ${total} of ${MOST_BOOKMARKS} bookmarks. Click a list to see its games`
		newButton.disabled = lists.length >= MOST_LISTS
		head.dataset["search"] =
			`bookmark lists list new rename delete remove games ${lists.map((list) => list.name).join(" ")}`

		listElem.replaceChildren(...lists.map((list) => listRow(list, lists)))

		if (focusKey) {
			find<HTMLElement>(
				listElem,
				`.btr-nav-item[data-key="${CSS.escape(focusKey)}"] .btr-nav-grip`,
			)?.focus()
			focusKey = null
		}
	}

	on(newButton, "click", async () => {
		const name = await askListName({ title: "New list", confirm: "Create" })
		const id = name ? addBookmarkList(name) : null

		if (id !== null) {
			expanded.add(id)
			render()
		}
	})

	sortable(
		listElem,
		(keys) => update((lists) => orderLists(lists, keys.map(Number))),
		(key) => (focusKey = key),
	)

	onBookmarksChange(render)
	render()
}
