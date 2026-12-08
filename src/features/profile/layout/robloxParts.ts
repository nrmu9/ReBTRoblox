import { html } from "@/dom/html"
import type { Layout } from "@/features/profile/layout/types"
import { redirectEvents } from "@/dom/elements"
import { find, req } from "@/dom/query"
import { must } from "@/util"
import { button, setButtonLabel } from "@/ui/button"

/** Each part once, when Roblox draws it. */
const onPart = <E extends HTMLElement>(
	{ ctx, platform }: Layout,
	selector: string,
	fn: (element: E) => void,
) =>
	void ctx.waitFor<E>(selector, { root: platform }).then((element) => {
		if (element) {
			fn(element)
		}
	})

/** The game they're in, as a link under the name. */
const showHeaderStatus = ({ ctx }: Layout, header: HTMLElement) =>
	void ctx.waitFor<HTMLElement>(".avatar-status", { root: header }).then((first) => {
		const cont = first?.parentElement

		if (!cont) {
			return
		}

		const statusDiv = html`<div class="btr-header-status-parent text-body-large"></div>`
		cont.append(statusDiv)

		let lastStatus: Element | null = null

		const update = () => {
			const status = find<HTMLAnchorElement>(cont, ".avatar-status")

			if (status !== lastStatus) {
				lastStatus = status

				if (status) {
					ctx.observe(
						status,
						{ childList: true, subtree: true, attributeFilter: ["class"] },
						update,
					)
				}
			}

			const placeId = status?.href?.match(/PlaceId=(\d+)/)?.[1]
			const game = status && find(status, ".game")

			if (game && placeId) {
				statusDiv.replaceChildren(
					html<HTMLAnchorElement>`<a href="/games/${placeId}/" title="${game.title}"
						><span class="btr-header-status-text btr-status-ingame">${game.title}</span></a
					>`,
				)
			} else {
				statusDiv.replaceChildren()
			}
		}

		ctx.observe(cont, { childList: true }, update)
		update()
	})

// In the banner it's still in the React root. In About the avatar's redirect carries its events.
const addWearingToggle = (layout: Layout, wearing: HTMLElement) => {
	const { ctx, root, platform } = layout
	const toggleItems = button({ label: "Show Items", size: "small", className: "btr-toggle-items" })
	const avatar = find(root, ".profile-avatar-left") ?? req(platform, ".profile-avatar-left")
	must(avatar.parentElement, "avatar parent").append(toggleItems)

	wearing.classList.add("btr-currently-wearing", "stroke-muted", "stroke-standard", "shadow-transient-high")
	toggleItems.after(wearing)

	const onClick = (ev: Event) => {
		// In About, avatar clicks are copied to where Roblox put it, which looks like a click outside.
		if (!ev.isTrusted) {
			return
		}

		const path = ev.composedPath()

		if (!path.includes(wearing) && !path.includes(toggleItems)) {
			toggle()
		}
	}

	const toggle = () => {
		wearing.classList.toggle("visible")
		const visible = wearing.classList.contains("visible")
		setButtonLabel(toggleItems, visible ? "Hide Items" : "Show Items")
		toggleItems.setAttribute("aria-expanded", String(visible))

		if (visible) {
			document.addEventListener("click", onClick, { signal: ctx.signal })
		} else {
			document.removeEventListener("click", onClick)
		}
	}

	ctx.on(toggleItems, "click", toggle)
}

/** Moves Roblox's own parts into the layout, keeping React's events working where they land. */
export const moveRobloxParts = (layout: Layout): void => {
	const { root, classic } = layout

	// The carousel measures 0px in the hidden tab. Its wrapper moves instead, since React never touches it.
	onPart(layout, ".btr-wrapper-Friends", (friends) => {
		const container = must(friends.parentElement, "friends parent")

		find(root, ".placeholder-friends")?.replaceWith(friends)
		// A friend tile's hover card is React's pointer enter, which only sees bubbling events.
		redirectEvents(friends, container, true)
	})

	if (classic) {
		onPart(layout, ".btr-wrapper-Avatar", (avatar) => {
			const container = must(avatar.parentElement, "avatar parent")

			find(root, ".placeholder-avatar")?.replaceWith(avatar)
			// Its 3D button is a react onClick, so the events have to bubble.
			redirectEvents(avatar, container, true)
		})
	}

	onPart(layout, ".user-profile-header", (header) => showHeaderStatus(layout, header))
	onPart(layout, ".btr-wrapper-CurrentlyWearing", (wearing) => addWearingToggle(layout, wearing))

	onPart(layout, ".btr-wrapper-Store", (store) => {
		const container = must(store.parentElement, "store parent")

		find(root, ".placeholder-store")?.replaceWith(store)
		redirectEvents(store, container)
	})

	onPart(layout, ".btr-wrapper-Collections", (collections) => {
		const container = must(collections.parentElement, "collections parent")

		find(root, ".placeholder-collections")?.replaceWith(collections)
		redirectEvents(collections, container)
	})
}
