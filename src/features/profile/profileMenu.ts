import { watch } from "@/dom/watch"
import { find } from "@/dom/query"
import { on } from "@/dom/events"
import { cloneOf } from "@/dom/html"
import type { UserId } from "@/api/ids"

export interface ProfileMenuItem {
	/** Marks the entry, so each menu gets it once. */
	key: string
	/** Read each time the menu opens. */
	label: () => string
	run: () => void
	/** The pointer is on the entry, so it may run next. */
	onPoint?: () => void
}

type MenuHandler = (menu: HTMLElement) => void

const MENU = ".foundation-web-menu"

// Found by link address, as the labels are translated.
const inventoryLink = (userId: UserId) => `a[role=menuitem][href="/users/${userId}/inventory"]`

const menus = new Map<number, { handlers: Set<MenuHandler>; stop: AbortController }>()

export const onProfileMenu = (userId: UserId, handler: MenuHandler, signal: AbortSignal): void => {
	if (signal.aborted) {
		return
	}

	let shared = menus.get(userId)

	if (shared) {
		const open = document.querySelectorAll(inventoryLink(userId))

		for (let index = 0; index < open.length; index++) {
			const menu = open[index]?.closest<HTMLElement>(MENU)

			if (menu) {
				handler(menu)
			}
		}
	} else {
		const handlers = new Set<MenuHandler>()
		const stop = new AbortController()
		shared = { handlers, stop }
		menus.set(userId, shared)

		watch(
			inventoryLink(userId),
			(link) => {
				const menu = link.closest<HTMLElement>(MENU)

				if (menu) {
					for (const run of handlers) {
						run(menu)
					}
				}
			},
			{ signal: stop.signal },
		)
	}

	const { handlers, stop } = shared
	handlers.add(handler)

	signal.addEventListener(
		"abort",
		() => {
			handlers.delete(handler)

			if (!handlers.size && menus.get(userId) === shared) {
				stop.abort()
				menus.delete(userId)
			}
		},
		{ once: true },
	)
}

const closeMenu = (menu: HTMLElement) =>
	// The menu only closes for its own entries. Deferred because a detached item misses it.
	setTimeout(() => menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))

/** Null when the menu has no entry to copy. */
export const menuEntry = (
	menu: HTMLElement,
	className: string,
	label: string,
	run: () => void,
): HTMLElement | null => {
	const template = find(menu, "button[role=menuitem]:not([class*=btr-])")

	if (!template) {
		return null
	}

	const entry = cloneOf(template)
	entry.classList.add(className)
	entry.removeAttribute("data-radix-collection-item")

	const title = entry.querySelector(".foundation-web-menu-item-title")
	if (title) {
		title.textContent = label
	}

	entry.addEventListener("click", () => {
		run()
		closeMenu(menu)
	})

	return entry
}

export const addProfileMenuItem = (userId: UserId, item: ProfileMenuItem, signal: AbortSignal): void =>
	onProfileMenu(
		userId,
		(menu) => {
			const links = menu.querySelectorAll("a[role=menuitem]")
			const after = links[links.length - 1]

			if (!after || menu.querySelector(`.btr-menu-${item.key}`)) {
				return
			}

			const entry = menuEntry(menu, `btr-menu-${item.key}`, item.label(), item.run)

			if (entry) {
				const { onPoint } = item

				if (onPoint) {
					on(entry, "pointerenter", onPoint, { once: true })
				}

				after.after(entry)
			}
		},
		signal,
	)
