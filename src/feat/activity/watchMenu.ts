import { onList, setOnList } from "@/feat/activity/lists"
import { watch } from "@/core/watch"

export const addWatchMenuItem = (userId: number, signal: AbortSignal): void => {
	// A React portal, found by its link addresses, as the labels are translated.
	watch<HTMLElement>(
		`.foundation-web-menu:has(a[role=menuitem][href="/users/${userId}/inventory"])`,
		(menu) => {
			// One of Roblox's, not an entry the profile page added.
			const template = menu.$find<HTMLElement>("button[role=menuitem]:not([class*=btr-])")
			const links = menu.$findAll("a[role=menuitem]")
			const after = links[links.length - 1]

			if (!template || !after || menu.$find(".btr-watch-menu-item")) {
				return
			}

			const item = template.cloneNode(true) as HTMLElement
			item.classList.add("btr-watch-menu-item")
			item.removeAttribute("data-radix-collection-item")

			const title = item.$find(".foundation-web-menu-item-title")
			if (title) {
				title.textContent = onList("watched", userId) ? "Stop watching" : "Watch activity"
			}

			item.$on("click", () => {
				setOnList("watched", userId, !onList("watched", userId))
				// The menu only closes for its own entries; deferred, as a detached item misses it.
				setTimeout(() =>
					menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
				)
			})

			after.after(item)
		},
		{ signal },
	)
}
