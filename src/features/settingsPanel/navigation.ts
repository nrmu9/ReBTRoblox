import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { Navigation, type NavigationElement } from "@/features/navigation/navigation"
import {
	currentItems,
	NAV_LISTS,
	readHidden,
	readOrder,
	saveOrder,
	setHidden,
} from "@/features/navigation/navOrder"
import { SETTINGS } from "@/platform/settings"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { find, findAll, req, toArray } from "@/dom/query"
import { on } from "@/dom/events"

// Our items keep their switches in navigation.elements. Others hide through the order lists.

// Names for the items Roblox gives no text, by their key.
const ITEM_NAMES: Record<string, string> = {
	"class:navbar-robux": "Robux",
	"id:navbar-robux": "Robux",
	"class:navbar-settings": "Settings",
	"id:navbar-settings": "Settings",
	// Roblox's magnifier, only there when the window is too narrow for the search box.
	"class:rbx-navbar-right-search": "Search (narrow windows)",
	"id:rbx-navbar-right-search": "Search (narrow windows)",
	"class:btr-navbar-voice": "Voice status",
	"id:btr-navbar-voice": "Voice status",
	"id:btr-navbar-privacy": "Privacy",
	"link:/plus?card": "Roblox Plus banner",
}

/** Marked on the entry, or on the link inside it for a sidebar link that is only hidden. */
const elementOf = (key: string, item?: HTMLElement) => {
	if (key.startsWith("btr:")) {
		return Navigation.elements[key.slice(4).replace(/#\d+$/, "")] ?? null
	}

	// Hidden by a rule on the page rather than a marker on the item.
	if (key === "link:/plus?referrals") {
		return Navigation.elements["sidebar_referral"] ?? null
	}

	const marker = item?.querySelector('[class*="btr-nav-node-"]')
	const name =
		marker &&
		toArray(marker.classList)
			.find((name) => name.startsWith("btr-nav-node-"))
			?.slice(13)
	return name ? (Navigation.elements[name] ?? null) : null
}

const elementName = (element: NavigationElement) =>
	String(element.label ?? element.name).replace(/^Show /, "")

// Counts and "New" badges are separate elements. Only whole ones are left out, so names keep their digits.
const BADGE_TEXT = /^(\d[\d,.]*[KMB+]?|New)$/

const labelText = (item: HTMLElement) => {
	const parts: string[] = []
	const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT)

	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const text = (node.textContent ?? "").trim()

		if (text && !BADGE_TEXT.test(text)) {
			parts.push(text)
		}
	}

	return parts.join(" ").replace(/\s+/g, " ")
}

const itemName = (key: string, item: HTMLElement) => {
	const element = elementOf(key, item)

	if (element?.label) {
		return elementName(element)
	}

	const known = ITEM_NAMES[key.replace(/#\d+$/, "")]

	if (known) {
		return known
	}

	// A slot Roblox fills with a different game each time.
	if (key.startsWith("link:/games")) {
		return "Featured experience"
	}

	const control = item.querySelector("a, button")
	return (
		labelText(item) ||
		control?.getAttribute("aria-label") ||
		control?.getAttribute("title") ||
		(item.textContent ?? "").replace(/\s+/g, " ").trim() ||
		key.replace(/^\w+:/, "")
	)
}

export const gripIcon = () =>
	html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
		<g fill="currentColor">
			<circle cx="9" cy="6" r="1.6" />
			<circle cx="15" cy="6" r="1.6" />
			<circle cx="9" cy="12" r="1.6" />
			<circle cx="15" cy="12" r="1.6" />
			<circle cx="9" cy="18" r="1.6" />
			<circle cx="15" cy="18" r="1.6" />
		</g>
	</svg>`

const eyeIcon = () =>
	html`<svg
		viewBox="0 0 24 24"
		width="20"
		height="20"
		aria-hidden="true"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
	>
		<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
		<circle cx="12" cy="12" r="3" />
		<path class="btr-nav-eye-slash" d="M4 4l16 16" />
	</svg>`

/** Pressed while it is shown. */
export const eyeButton = (name: string, shown: boolean, onToggle: () => void) => {
	const button = html<HTMLButtonElement>`<button type="button" class="btr-nav-eye"></button>`
	button.append(eyeIcon())
	button.setAttribute("aria-pressed", String(shown))
	button.setAttribute("aria-label", `${shown ? "Hide" : "Show"} ${name}`)
	button.title = shown ? "Shown. Click to hide" : "Hidden. Click to show"
	on(button, "click", onToggle)
	return button
}

const optionsOf = (element: NavigationElement | null | undefined) => {
	const options = Object.values(element?.settings ?? {})

	if (!element || !options.length) {
		return null
	}

	const wrap = html`<div class="btr-nav-options"></div>`

	for (const option of options) {
		const chip = html<HTMLButtonElement>`<button type="button" class="btr-nav-option"></button>`
		chip.textContent = elementName(option)
		chip.setAttribute("aria-pressed", String(!!option.enabled))
		chip.disabled = !element.enabled
		on(chip, "click", () => option.setEnabled(!option.enabled))
		wrap.append(chip)
	}

	return wrap
}

const EASE = "cubic-bezier(0.2, 0, 0, 1)"

const rowsIn = (root: HTMLElement) => findAll<HTMLElement>(root, ".btr-nav-item[data-key]")

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches

const glide = (elements: HTMLElement[], change: () => void) => {
	const before = new Map(elements.map((element) => [element, element.getBoundingClientRect().top]))
	change()

	if (calm()) {
		return
	}

	for (const [element, top] of before) {
		const delta = top - element.getBoundingClientRect().top

		if (delta) {
			element.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], {
				duration: 200,
				easing: EASE,
			})
		}
	}
}

export const sortable = (
	list: HTMLElement,
	save: (keys: string[]) => void,
	focusAfter: (key: string) => void,
) => {
	let dragging: HTMLElement | null = null
	const keys = () => findAll<HTMLElement>(list, "> *").flatMap((item) => item.dataset["key"] ?? [])

	list.addEventListener("pointerdown", (ev) => {
		const handle = (ev.target as Element).closest(".btr-nav-grip")
		const item = handle?.closest<HTMLElement>(".btr-nav-item")

		// Only the handle starts a drag, so the eye and options stay clickable.
		if (item) {
			item.draggable = true
		}
	})

	list.addEventListener("dragstart", (ev) => {
		dragging = (ev.target as Element).closest<HTMLElement>(".btr-nav-item")

		if (!dragging) {
			return
		}

		ev.dataTransfer?.setData("text/plain", dragging.dataset["key"] ?? "")

		if (ev.dataTransfer) {
			ev.dataTransfer.effectAllowed = "move"
		}

		dragging.classList.add("btr-nav-dragging")
	})

	list.addEventListener("dragover", (ev) => {
		if (!dragging) {
			return
		}

		ev.preventDefault()

		const over = (ev.target as Element).closest<HTMLElement>(".btr-nav-item")

		if (!over || over === dragging || over.parentElement !== list) {
			return
		}

		const box = over.getBoundingClientRect()
		const after = ev.clientY > box.top + box.height / 2
		const moved = dragging

		// Already in place. dragover keeps firing while the drag is held still.
		if ((after ? over.nextElementSibling : over.previousElementSibling) === moved) {
			return
		}

		glide(findAll<HTMLElement>(list, "> *"), () => over[after ? "after" : "before"](moved))
	})

	list.addEventListener("drop", (ev) => ev.preventDefault())

	list.addEventListener("dragend", () => {
		if (!dragging) {
			return
		}

		dragging.classList.remove("btr-nav-dragging")
		dragging.draggable = false
		dragging = null
		save(keys())
	})

	list.addEventListener("keydown", (ev) => {
		const item = (ev.target as Element)
			.closest<HTMLElement>(".btr-nav-grip")
			?.closest<HTMLElement>(".btr-nav-item")

		if (!item || (ev.key !== "ArrowUp" && ev.key !== "ArrowDown")) {
			return
		}

		ev.preventDefault()

		const sibling = ev.key === "ArrowUp" ? item.previousElementSibling : item.nextElementSibling

		if (sibling) {
			glide(findAll<HTMLElement>(list, "> *"), () =>
				sibling[ev.key === "ArrowUp" ? "before" : "after"](item),
			)
			focusAfter(item.dataset["key"]!)
			save(keys())
		}
	})
}

export const navigationEditorRows = () => [
	html`<p class="btr-exp-note">
		These are the top bar and sidebar of the current page. Drag an item by its handle to move it, or click
		the eye to hide it. New items that Roblox adds later stay next to the item before them.
	</p>`,
	html`<div class="btr-settings-nav-editor"></div>`,
]

export const addNavigationEditor = (modal: OpenSettingsModal) => {
	const host = find(modal.settingsDiv, ".btr-settings-nav-editor")

	if (!host) {
		return
	}

	// Saving redraws the lists, so the moved item's handle gets the focus back.
	let focusKey: string | null = null

	const listCard = (list: (typeof NAV_LISTS)[number], shown: Set<string>) => {
		const card = html`<section class="btr-nav-card">
			<header class="btr-nav-card-head">
				<h4 class="btr-nav-card-title"></h4>
			</header>
			<ol class="btr-nav-list"></ol>
		</section>`

		req(card, ".btr-nav-card-title").textContent = list.label
		const listElem = req(card, ".btr-nav-list")
		const items = currentItems(list.name)

		if (readOrder()[list.name]) {
			const reset = html<HTMLButtonElement>`<button type="button" class="btr-nav-reset">
				Reset order
			</button>`
			on(reset, "click", () => saveOrder(list.name, null))
			req(card, "header").append(reset)
		}

		if (!items?.length) {
			listElem.append(html`<li class="btr-nav-empty">Not on this page</li>`)
			return card
		}

		const hiddenHere = readHidden()[list.name] ?? []

		for (const { key, item } of items) {
			const element = elementOf(key, item)
			const name = itemName(key, item)
			const listedHidden = hiddenHere.includes(key)
			// An item with its own switch can also sit in the hidden list, and either one hides it.
			const shownNow = (element ? !!element.enabled : true) && !listedHidden

			if (element) {
				shown.add(element.name)
			}

			const row = html`<li class="btr-nav-item">
				<button type="button" class="btr-nav-grip"></button>
				<div class="btr-nav-text">
					<span class="btr-nav-name"></span>
				</div>
			</li>`

			row.dataset["key"] = key
			row.classList.toggle("btr-nav-item-off", !shownNow)

			const grip = req<HTMLButtonElement>(row, ".btr-nav-grip")
			grip.append(gripIcon())
			grip.setAttribute("aria-label", `Move ${name}: drag, or use the up and down arrow keys`)
			grip.title = "Drag to move"

			req(row, ".btr-nav-name").textContent = name

			const options = optionsOf(element)

			if (options) {
				req(row, ".btr-nav-text").append(options)
			}

			row.append(
				eyeButton(name, shownNow, () => {
					if (shownNow) {
						if (element) {
							element.setEnabled(false)
						} else {
							setHidden(list.name, key, true)
						}

						return
					}

					if (listedHidden) {
						setHidden(list.name, key, false)
					}

					if (element && !element.enabled) {
						element.setEnabled(true)
					}
				}),
			)

			listElem.append(row)
		}

		sortable(
			listElem,
			(keys) => saveOrder(list.name, keys),
			(key) => (focusKey = key),
		)

		return card
	}

	const render = () => {
		const shown = new Set<string>()
		const cards = NAV_LISTS.map((list) => listCard(list, shown))

		// Our items that are not in a bar on this page, such as the Plus banner.
		const others = Object.values(Navigation.elements).filter(
			(element) => !element.parent && !shown.has(element.name),
		)

		if (others.length) {
			const card = html`<section class="btr-nav-card">
				<header class="btr-nav-card-head">
					<h4 class="btr-nav-card-title">Not in a bar on this page</h4>
				</header>
				<ul class="btr-nav-list"></ul>
			</section>`

			for (const element of others) {
				const name = elementName(element)
				const row = html`<li class="btr-nav-item btr-nav-item-fixed">
					<div class="btr-nav-text"><span class="btr-nav-name"></span></div>
				</li>`

				req(row, ".btr-nav-name").textContent = name
				row.dataset["key"] = `element:${element.name}`
				row.classList.toggle("btr-nav-item-off", !element.enabled)

				const options = optionsOf(element)

				if (options) {
					req(row, ".btr-nav-text").append(options)
				}

				row.append(eyeButton(name, !!element.enabled, () => element.setEnabled(!element.enabled)))
				req(card, ".btr-nav-list").append(row)
			}

			cards.push(card)
		}

		const before = new Map(
			(rowsIn(host) as HTMLElement[]).map((row) => [
				row.dataset["key"],
				{ top: row.getBoundingClientRect().top, off: row.classList.contains("btr-nav-item-off") },
			]),
		)

		host.replaceChildren(...cards)

		if (!calm()) {
			for (const row of rowsIn(host) as HTMLElement[]) {
				const was = before.get(row.dataset["key"])

				if (!was) {
					continue
				}

				const delta = was.top - row.getBoundingClientRect().top

				if (delta) {
					row.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], {
						duration: 200,
						easing: EASE,
					})
				}

				if (was.off !== row.classList.contains("btr-nav-item-off")) {
					find(row, ".btr-nav-name")?.animate([{ opacity: 0.2 }, { opacity: 1 }], {
						duration: 220,
						easing: EASE,
					})
				}
			}
		}

		if (focusKey) {
			;(
				find(
					host,
					`.btr-nav-item[data-key="${CSS.escape(focusKey)}"] .btr-nav-grip`,
				) as HTMLElement | null
			)?.focus()
			focusKey = null
		}
	}

	SETTINGS.onChange("navigation.order", render)
	SETTINGS.onChange("navigation.hiddenItems", render)
	SETTINGS.onChange("navigation.elements", render)
	render()

	// The panel can be built before Roblox draws its bars, so the lists are read again.
	const page = host.closest(".btr-settings-page")
	const selected = () => !!page?.classList.contains("selected")
	let pending: ReturnType<typeof setTimeout> | undefined

	const soon = () => {
		clearTimeout(pending)
		pending = setTimeout(() => {
			// Not under a drag, which a redraw would cut short.
			if (selected() && !host.querySelector(".btr-nav-dragging")) {
				render()
			}
		}, 150)
	}

	for (const { selector } of NAV_LISTS) {
		watch<Element>(selector, (container) => {
			soon()
			new MutationObserver(soon).observe(container, { childList: true })
		})
	}

	if (page) {
		new MutationObserver(() => {
			if (selected()) {
				host.classList.add("btr-nav-entering")
				render()
				setTimeout(() => host.classList.remove("btr-nav-entering"), 500)
			}
		}).observe(page, { attributeFilter: ["class"] })
	}
}
