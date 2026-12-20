import { watch } from "@/dom/watch"
import { find, toArray } from "@/dom/query"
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
const ROBLOX_ENTRY = `${MENU} [role=menuitem]:not([class*=btr-])`
const HEADER_BUTTON = "user-profile-header-contextual-menu-button"

/** The menu has no links when they blocked you, so the button that opened it also counts. */
const isMenuOf = (menu: HTMLElement, userId: UserId): boolean => {
	const inventory = find(menu, 'a[role=menuitem][href$="/inventory"]')

	if (inventory) {
		return inventory.getAttribute("href") === `/users/${userId}/inventory`
	}

	const popup = menu.closest("[role=dialog]")
	return !!popup?.id && !!document.querySelector(`#${HEADER_BUTTON}[aria-controls="${popup.id}"]`)
}

const menuOf = (entry: Element, userId: UserId): HTMLElement | null => {
	const menu = entry.closest<HTMLElement>(MENU)
	return menu && isMenuOf(menu, userId) ? menu : null
}

const menus = new Map<number, { handlers: Set<MenuHandler>; stop: AbortController }>()

export const onProfileMenu = (userId: UserId, handler: MenuHandler, signal: AbortSignal): void => {
	if (signal.aborted) {
		return
	}

	let shared = menus.get(userId)

	if (shared) {
		const open = document.querySelectorAll(ROBLOX_ENTRY)

		for (let index = 0; index < open.length; index++) {
			const entry = open[index]
			const menu = entry && menuOf(entry, userId)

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
			ROBLOX_ENTRY,
			(entry) => {
				const menu = menuOf(entry, userId)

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

/** Your own menu has only links to copy. */
const buttonFromLink = (link: HTMLElement): HTMLElement => {
	const entry = document.createElement("button")

	for (const { name, value } of link.attributes) {
		if (name !== "href") {
			entry.setAttribute(name, value)
		}
	}

	entry.type = "button"
	entry.append(...toArray(cloneOf(link).childNodes))
	return entry
}

/** Null when the menu has no entry to copy. */
export const menuEntry = (
	menu: HTMLElement,
	className: string,
	label: string,
	run: () => void,
): HTMLElement | null => {
	const button = find(menu, "button[role=menuitem]:not([class*=btr-])")
	const link = find(menu, "a[role=menuitem]:not([class*=btr-])")
	const entry = button ? cloneOf(button) : link && buttonFromLink(link)

	if (!entry) {
		return null
	}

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
			const before = find(menu, "[role=menuitem]:not(.btr-folded-menu-item)")

			if (!before || menu.querySelector(`.btr-menu-${item.key}`)) {
				return
			}

			const entry = menuEntry(menu, `btr-menu-${item.key}`, item.label(), item.run)

			if (entry) {
				const { onPoint } = item

				if (onPoint) {
					on(entry, "pointerenter", onPoint, { once: true })
				}

				if (after) {
					after.after(entry)
				} else {
					before.before(entry)
				}
			}
		},
		signal,
	)
