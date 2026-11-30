import { html } from "@/dom/html"
import { trapScroll } from "@/dom/util"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { onEscape } from "@/ui/layers"
import { req, findAll } from "@/dom/query"
import { on } from "@/dom/events"

// The hidden native select stays the one place the value lives; the menu mirrors it.
export const selectUpgrader = (
	modal: HTMLElement,
	body: HTMLElement,
	signal: AbortSignal = new AbortController().signal,
): ((select: HTMLSelectElement) => void) => {
	const menu = html`<div class="btr-dropdown-menu" role="listbox" tabindex="-1" hidden></div>`
	trapScroll(menu)
	modal.append(menu)

	let owner: HTMLSelectElement | null = null
	let ownerButton: HTMLButtonElement | null = null
	let active = -1
	let closeTimer: ReturnType<typeof setTimeout> | undefined
	let removeEscape = () => {}

	const options = () => findAll<HTMLElement>(menu, "> *")

	const setActive = (index: number) => {
		const items = options()
		active = Math.max(0, Math.min(items.length - 1, index))

		items.forEach((item, i) => item.classList.toggle("btr-dropdown-active", i === active))
		items[active]?.scrollIntoView({ block: "nearest" })
	}

	const close = (focusButton = false) => {
		if (!owner) {
			return
		}

		ownerButton!.setAttribute("aria-expanded", "false")
		removeEscape()

		if (focusButton) {
			ownerButton!.focus()
		}

		owner = null
		ownerButton = null
		menu.classList.remove("btr-dropdown-open")

		clearTimeout(closeTimer)
		closeTimer = setTimeout(() => {
			if (!owner) {
				menu.hidden = true
			}
		}, 150)
	}

	const choose = (index: number) => {
		const select = owner
		const item = options()[index]

		close(true)

		if (select && item && select.value !== item.dataset["value"]) {
			select.value = item.dataset["value"]!
			select.dispatchEvent(new Event("change"))
		}
	}

	const open = (select: HTMLSelectElement, button: HTMLButtonElement) => {
		clearTimeout(closeTimer)
		removeEscape()
		owner = select
		ownerButton = button
		button.setAttribute("aria-expanded", "true")
		// Above the dialog's own layer, so Escape closes the menu first.
		removeEscape = onEscape(() => close(true), signal)

		menu.replaceChildren()

		for (const option of select.options) {
			const item = html`<div class="btr-dropdown-option" role="option">
				<span class="btr-dropdown-option-label">${option.textContent?.trim() ?? ""}</span>
			</div>`

			item.dataset["value"] = option.value
			item.setAttribute("aria-selected", String(option.selected))
			item.title = option.title || option.textContent?.trim() || ""

			on(item, "pointermove", () => setActive(options().indexOf(item)))
			on(item, "click", () => choose(options().indexOf(item)))
			menu.append(item)
		}

		const rect = button.getBoundingClientRect()
		const below = innerHeight - rect.bottom - 16
		const above = rect.top - 16
		const up = below < 240 && above > below

		menu.hidden = false
		menu.style.minWidth = `${rect.width}px`
		menu.style.maxHeight = `${Math.min(320, up ? above : below)}px`
		menu.style.left = `${Math.min(rect.left, innerWidth - menu.offsetWidth - 16)}px`
		menu.style.top = up ? "" : `${rect.bottom + 4}px`
		menu.style.bottom = up ? `${innerHeight - rect.top + 4}px` : ""
		menu.classList.toggle("btr-dropdown-up", up)

		setActive(select.selectedIndex)
		requestAnimationFrame(() => {
			if (owner === select) {
				menu.classList.add("btr-dropdown-open")
			}
		})
	}

	// Capture, so these keys work the menu rather than the page under it.
	document.addEventListener(
		"keydown",
		(ev: KeyboardEvent) => {
			if (!owner) {
				return
			}

			const count = options().length
			let handled = true

			switch (ev.key) {
				case "ArrowDown":
					setActive(active + 1)
					break
				case "ArrowUp":
					setActive(active - 1)
					break
				case "Home":
					setActive(0)
					break
				case "End":
					setActive(count - 1)
					break
				case "Enter":
				case " ":
					choose(active)
					break
				case "Tab":
					close()
					handled = false
					break
				default: {
					// Type a letter to jump to the next option starting with it.
					const key = ev.key.length === 1 ? ev.key.toLowerCase() : ""
					const items = options()
					const next = key
						? [...items.slice(active + 1), ...items.slice(0, active + 1)].find((item) =>
								item.textContent?.trim().toLowerCase().startsWith(key),
							)
						: null

					if (next) {
						setActive(items.indexOf(next))
					} else {
						handled = false
					}
				}
			}

			if (handled) {
				ev.preventDefault()
				ev.stopPropagation()
			}
		},
		{ capture: true, signal },
	)

	document.addEventListener(
		"pointerdown",
		(ev: Event) => {
			if (owner && !menu.contains(ev.target as Node) && !ownerButton!.contains(ev.target as Node)) {
				close()
			}
		},
		{ capture: true, signal },
	)

	body.addEventListener("scroll", () => close(), { passive: true, signal })
	window.addEventListener("resize", () => close(), { signal })

	const nativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!

	const upgradeSelect = (select: HTMLSelectElement) => {
		const button = html<HTMLButtonElement>`<button
			type="button"
			class="btr-dropdown"
			aria-haspopup="listbox"
			aria-expanded="false"
		>
			<span class="btr-dropdown-label"></span>
			<span class="btr-dropdown-chevron" aria-hidden="true"></span>
		</button>`

		if (select.id) {
			button.id = select.id
			select.removeAttribute("id")
		}

		const ariaLabel = select.getAttribute("aria-label")
		if (ariaLabel) {
			button.setAttribute("aria-label", ariaLabel)
		}

		select.tabIndex = -1
		select.after(button)

		const refresh = () => {
			const selected = select.selectedOptions[0]
			req(button, ".btr-dropdown-label").textContent = selected?.textContent?.trim() ?? ""
			button.title = selected?.title || selected?.textContent?.trim() || ""
			button.disabled = select.disabled
		}

		// The rest of the panel sets the value directly, which fires no event.
		Object.defineProperty(select, "value", {
			configurable: true,
			get: () => nativeValue.get!.call(select),
			set: (value) => {
				nativeValue.set!.call(select, value)
				refresh()
			},
		})

		new MutationObserver(refresh).observe(select, {
			attributes: true,
			attributeFilter: ["disabled"],
			childList: true,
			subtree: true,
		})

		on(button, "click", () => (owner === select ? close() : open(select, button)))
		on(button, "keydown", (ev: KeyboardEvent) => {
			if (!owner && ["ArrowDown", "ArrowUp", "Enter", " "].includes(ev.key)) {
				ev.preventDefault()
				open(select, button)
			}
		})

		refresh()
	}

	return upgradeSelect
}

export const upgradeSelects = (state: OpenSettingsModal) => {
	const modal: HTMLElement = state.settingsDiv
	const upgradeSelect = selectUpgrader(modal, req(modal, ".btr-settings-body"))

	for (const select of findAll<HTMLSelectElement>(modal, ".btr-select select")) {
		upgradeSelect(select)
	}

	state["upgradeSelect"] = upgradeSelect
}
