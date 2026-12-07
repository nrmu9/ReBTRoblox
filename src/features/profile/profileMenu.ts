import { watch } from "@/dom/watch"

export interface ProfileMenuItem {
	/** Marks the entry, so each menu gets it once. */
	key: string
	/** Read each time the menu opens. */
	label: () => string
	run: () => void
}

type MenuHandler = (menu: HTMLElement) => void

const MENU = ".foundation-web-menu"

// A React portal, found by its link addresses as the labels are translated.
const inventoryLink = (userId: number) => `a[role=menuitem][href="/users/${userId}/inventory"]`

// One watch per profile for every feature, on a selector the watch engine can check per node.
const menus = new Map<number, { handlers: Set<MenuHandler>; stop: AbortController }>()

/** Runs each time the ... menu on someone's profile opens. */
export const onProfileMenu = (userId: number, handler: MenuHandler, signal: AbortSignal): void => {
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
	// The menu only closes for its own entries; deferred, as a detached item misses it.
	setTimeout(() => menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))

/** A copy of one of Roblox's own entries in the menu, or null when it has none to copy. */
export const menuEntry = (
	menu: HTMLElement,
	className: string,
	label: string,
	run: () => void,
): HTMLElement | null => {
	const template = menu.querySelector<HTMLElement>("button[role=menuitem]:not([class*=btr-])")

	if (!template) {
		return null
	}

	const entry = template.cloneNode(true) as HTMLElement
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

/** An entry at the end of the ... menu's links on someone's profile. */
export const addProfileMenuItem = (userId: number, item: ProfileMenuItem, signal: AbortSignal): void =>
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
				after.after(entry)
			}
		},
		signal,
	)
