import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { Navigation, type NavigationElement } from "@/features/navigation/navigation"
import {
	currentItems,
	markedName,
	NAV_LISTS,
	NODE_CLASS,
	ownName,
	canRename,
	readHidden,
	readNames,
	readOrder,
	saveName,
	saveOrder,
	setHidden,
	type NavItemKey,
} from "@/features/navigation/navOrder"
import { labelNodes, originalText } from "@/features/navigation/navNames"
import { MAX_NAME_LENGTH, readName } from "@/features/navigation/settings"
import { SETTINGS } from "@/platform/settings"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { closestTo, find, findAll, req } from "@/dom/query"
import { on } from "@/dom/events"
import { onEscape } from "@/ui/layers"

// Our items keep their switches in navigation.elements. Others hide through the order lists.

// Names for the items Roblox gives no text, by their key.
const ITEM_NAMES: Readonly<Partial<Record<string, string>>> = {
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
} satisfies Record<NavItemKey, string>

/** Marked on the entry, or on the link inside it for a sidebar link that is only hidden. */
const elementOf = (key: string, item?: HTMLElement) => {
	const own = ownName(key)

	if (own !== null) {
		return Navigation.elements[own] ?? null
	}

	// Hidden by a rule on the page rather than a marker on the item.
	if (key === "link:/plus?referrals") {
		return Navigation.elements["sidebar_referral"] ?? null
	}

	const marker = item && find(item, `[class*="${NODE_CLASS}"]`)
	const name = marker && markedName(marker)
	return name ? (Navigation.elements[name] ?? null) : null
}

const elementName = (element: NavigationElement) =>
	String(element.label ?? element.name).replace(/^Show /, "")

const labelText = (item: HTMLElement) =>
	labelNodes(item)
		.map((node) => originalText(node).trim())
		.join(" ")
		.replace(/\s+/g, " ")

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

const ROW_ICONS = {
	rename: "M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5 4 20z",
	save: "M5 12.5l4.5 4.5L19 7.5",
	cancel: "M6 6l12 12M18 6L6 18",
}

const rowButton = (icon: keyof typeof ROW_ICONS, title: string, label: string, onClick: () => void) => {
	const button = html<HTMLButtonElement>`<button type="button" class="btr-nav-button btr-nav-${icon}">
		<svg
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
			<path d="${ROW_ICONS[icon]}" />
		</svg>
	</button>`
	button.title = title
	button.setAttribute("aria-label", label)
	on(button, "click", onClick)
	return button
}

interface Rename {
	original: string
	current: string | undefined
	onSave: (name: string | null) => void
}

/** Swaps the row's name for a text box, which saves when it loses focus. Roblox's name shows under a changed one. */
const addRename = (row: HTMLElement, { original, current, onSave }: Rename) => {
	const shown = req(row, ".btr-nav-name")
	const note = html`<span class="btr-nav-note"></span>`
	note.textContent = original
	shown.after(note)

	const draw = () => {
		shown.textContent = current ?? original
		note.hidden = !current
	}

	const edit = () => {
		const input = html<HTMLInputElement>`<input type="text" class="btr-exp-input btr-nav-name-input" />`
		input.maxLength = MAX_NAME_LENGTH
		input.placeholder = original
		input.value = current ?? ""
		input.setAttribute("aria-label", `Name for ${original}`)
		const save = rowButton("save", "Save", `Save the name for ${original}`, () => end(true))
		const cancel = rowButton("cancel", "Cancel", `Keep the old name for ${original}`, () => end(false))

		for (const button of [save, cancel]) {
			// Pressing one must not take the focus, which would save first.
			on(button, "mousedown", (ev) => ev.preventDefault())
		}

		shown.replaceWith(input)
		row.classList.add("btr-nav-editing")
		row.append(save, cancel)
		input.focus()
		input.select()

		let closed = false

		const close = (keep: boolean) => {
			if (closed) {
				return
			}

			closed = true
			stopEscape()
			const typed = readName(input.value)
			const name = typed === original ? null : typed

			if (keep && name !== (current ?? null)) {
				current = name ?? undefined
				onSave(name)
			}

			draw()
			input.replaceWith(shown)
			row.classList.remove("btr-nav-editing")
			save.remove()
			cancel.remove()
		}

		const end = (keep: boolean) => {
			close(keep)
			pencil.focus()
		}

		// On the shared stack, or the panel would take Escape and close.
		const stopEscape = onEscape(() => end(false))

		on(input, "blur", () => close(true))
		on(input, "keydown", (ev) => {
			if (ev.key === "Enter") {
				ev.preventDefault()
				end(true)
			}
		})
	}

	const pencil = rowButton("rename", "Rename", `Rename ${original}`, edit)
	draw()
	row.append(pencil)
}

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

const rowsIn = (root: HTMLElement) => findAll(root, ".btr-nav-item[data-key]")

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
	const keys = () => findAll(list, "> *").flatMap((item) => item.dataset["key"] ?? [])

	list.addEventListener("pointerdown", (ev) => {
		const handle = closestTo(ev.target, ".btr-nav-grip")
		const item = handle?.closest<HTMLElement>(".btr-nav-item")

		// Only the handle starts a drag, so the eye and options stay clickable.
		if (item) {
			item.draggable = true
		}
	})

	list.addEventListener("dragstart", (ev) => {
		dragging = closestTo(ev.target, ".btr-nav-item")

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

		const over = closestTo(ev.target, ".btr-nav-item")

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

		glide(findAll(list, "> *"), () => over[after ? "after" : "before"](moved))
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
		const item = closestTo(ev.target, ".btr-nav-grip")?.closest<HTMLElement>(".btr-nav-item")

		if (!item || (ev.key !== "ArrowUp" && ev.key !== "ArrowDown")) {
			return
		}

		ev.preventDefault()

		const sibling = ev.key === "ArrowUp" ? item.previousElementSibling : item.nextElementSibling

		if (sibling) {
			glide(findAll(list, "> *"), () => sibling[ev.key === "ArrowUp" ? "before" : "after"](item))
			focusAfter(item.dataset["key"] ?? "")
			save(keys())
		}
	})
}

export const navigationEditorRows = () => [
	html`<p class="btr-exp-note">
		These are the top bar and sidebar of the current page. Drag an item by its handle to move it, or click
		the eye to hide it. The pencil renames it, and an empty name brings Roblox's back. New items that
		Roblox adds later stay next to the item before them.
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
	// The row redraws itself. A full redraw would swallow the click that ended the edit.
	let savingName = false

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

			const grip = req(row, "button.btr-nav-grip")
			grip.append(gripIcon())
			grip.setAttribute("aria-label", `Move ${name}: drag, or use the up and down arrow keys`)
			grip.title = "Drag to move"

			req(row, ".btr-nav-name").textContent = name

			const options = optionsOf(element)

			if (options) {
				req(row, ".btr-nav-text").append(options)
			}

			if (canRename(list.name, key, item)) {
				addRename(row, {
					original: name,
					current: readNames()[list.name]?.[key],
					onSave: (next) => {
						savingName = true
						saveName(list.name, key, next)
						savingName = false
					},
				})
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
			rowsIn(host).map((row) => [
				row.dataset["key"],
				{ top: row.getBoundingClientRect().top, off: row.classList.contains("btr-nav-item-off") },
			]),
		)

		host.replaceChildren(...cards)

		if (!calm()) {
			for (const row of rowsIn(host)) {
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
			find(host, `.btr-nav-item[data-key="${CSS.escape(focusKey)}"] .btr-nav-grip`)?.focus()
			focusKey = null
		}
	}

	SETTINGS.onChange("navigation.order", render)
	SETTINGS.onChange("navigation.hiddenItems", render)
	SETTINGS.onChange("navigation.elements", render)
	SETTINGS.onChange("navigation.names", () => savingName || render())
	render()

	// The panel can be built before Roblox draws its bars, so the lists are read again.
	const page = host.closest(".btr-settings-page")
	const selected = () => !!page?.classList.contains("selected")
	let pending: ReturnType<typeof setTimeout> | undefined

	const soon = () => {
		clearTimeout(pending)
		pending = setTimeout(() => {
			// Not under a drag or a name being typed, which a redraw would cut short.
			if (selected() && !host.querySelector(".btr-nav-dragging, .btr-nav-name-input")) {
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
