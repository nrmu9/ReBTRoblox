import { watch } from "@/core/watch"

export interface ProfileMenuItem {
	/** Marks the entry, so each menu gets it once. */
	key: string
	/** Read each time the menu opens. */
	label: () => string
	run: () => void
}

/** An entry in the ... menu on someone's profile, made from one of Roblox's own. */
export const addProfileMenuItem = (userId: number, item: ProfileMenuItem, signal: AbortSignal): void => {
	// A React portal, found by its link addresses, as the labels are translated.
	watch(
		`.foundation-web-menu:has(a[role=menuitem][href="/users/${userId}/inventory"])`,
		(menu) => {
			const template = menu.querySelector<HTMLElement>("button[role=menuitem]:not([class*=btr-])")
			const links = menu.querySelectorAll("a[role=menuitem]")
			const after = links[links.length - 1]

			if (!template || !after || menu.querySelector(`.btr-menu-${item.key}`)) {
				return
			}

			const entry = template.cloneNode(true) as HTMLElement
			entry.classList.add(`btr-menu-${item.key}`)
			entry.removeAttribute("data-radix-collection-item")

			const title = entry.querySelector(".foundation-web-menu-item-title")
			if (title) {
				title.textContent = item.label()
			}

			entry.addEventListener("click", () => {
				item.run()
				// The menu only closes for its own entries; deferred, as a detached item misses it.
				setTimeout(() =>
					menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
				)
			})

			after.after(entry)
		},
		{ signal },
	)
}
