import { html } from "@/dom/html"
import { canAddTo, MOST_BOOKMARKS, MOST_LISTS, type Bookmark } from "@/features/bookmarks/list"
import { askListName } from "@/features/bookmarks/nameDialog"
import {
	addBookmarkList,
	getBookmarkLists,
	onBookmarksChange,
	setBookmarkedIn,
} from "@/features/bookmarks/store"
import { closeMenu, menu, menuItem, type Menu } from "@/ui/menu"
import { on } from "@/dom/events"

const checkItem = (label: string) => {
	const item = menuItem({ label, role: "menuitemcheckbox", className: "btr-bookmark-menu-item" })
	item.append(
		html`<span
			class="icon icon-regular-check size-500 btr-bookmark-menu-check"
			aria-hidden="true"
		></span>`,
	)
	return item
}

/** Roblox's menu of the lists, checked where the game is. Picking one adds or removes the game and keeps the menu open. */
export const openListMenu = (anchor: HTMLElement, game: Bookmark, onClose?: () => void): Menu => {
	const lists = getBookmarkLists()
	const items = lists.map((list) => {
		const item = checkItem(list.name)
		item.dataset["list"] = String(list.id)
		on(item, "click", () => {
			setBookmarkedIn(list.id, game, item.getAttribute("aria-checked") !== "true")
		})
		return item
	})

	const full = html`<p class="btr-bookmark-menu-note text-body-small content-muted margin-none" hidden>
		All ${MOST_BOOKMARKS} bookmarks are used. Remove some to add more
	</p>`

	const create = menuItem({ label: "New list…", className: "btr-bookmark-menu-new" })
	create.disabled = lists.length >= MOST_LISTS
	create.title = create.disabled ? `You have ${MOST_LISTS} lists, the most there can be` : ""
	on(create, "click", async () => {
		closeMenu()
		const name = await askListName({ title: "New list", confirm: "Create" })

		if (name) {
			addBookmarkList(name, game)
		}
	})

	const show = () => {
		const now = getBookmarkLists()
		let blocked = false

		for (const item of items) {
			const list = now.find((entry) => entry.id === Number(item.dataset["list"]))
			const saved = !!list?.games.some((entry) => entry.universeId === game.universeId)
			item.setAttribute("aria-checked", String(saved))
			item.disabled = !list || (!saved && !canAddTo(now, list.id))
			blocked ||= item.disabled && !!list
		}

		full.hidden = !blocked
	}

	const separator = html`<div role="separator" class="foundation-web-menu-separator"></div>`
	const stop = onBookmarksChange(show)
	show()

	return menu(anchor, [...items, full, separator, create], {
		label: "Bookmark lists",
		className: "btr-bookmark-menu",
		align: "start",
		onClose: () => {
			stop()
			onClose?.()
		},
	})
}
