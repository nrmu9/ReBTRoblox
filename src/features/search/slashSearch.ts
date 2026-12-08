import { defineFeature } from "@/runtime/define"
import { isSlashShortcut } from "@/features/search/slashKey"

// Quick Search adds its rows under this same input, so it is what the user types into either way.
const SEARCH_INPUT = "#navbar-universal-search input, .navbar-search input"
const SEARCH_TOGGLE = ".btn-navigation-nav-search-white-md"
const TYPING = "input, textarea, select, [contenteditable]:not([contenteditable='false'])"
const MODAL = "[aria-modal='true'], [role='alertdialog'], dialog[open], .modal.in"

const isShown = (element: Element) => element.getClientRects().length > 0

const shownSearchInput = (): HTMLInputElement | null => {
	const inputs = document.querySelectorAll<HTMLInputElement>(SEARCH_INPUT)

	for (let i = 0; i < inputs.length; i++) {
		const input = inputs[i]
		if (input && isShown(input)) {
			return input
		}
	}

	return null
}

const isTyping = (target: EventTarget | null): boolean => {
	const element = target instanceof Element ? target : document.activeElement
	return (
		!!element &&
		(!!element.closest(TYPING) || (element instanceof HTMLElement && element.isContentEditable))
	)
}

const isDialogOpen = (): boolean => {
	const modals = document.querySelectorAll(MODAL)

	for (let i = 0; i < modals.length; i++) {
		const modal = modals[i]
		if (modal && isShown(modal)) {
			return true
		}
	}

	return false
}

const focus = (input: HTMLInputElement) => {
	input.focus()
	input.select()
}

/** "/" anywhere focuses the search box in the top bar. */
export const slashSearchFeature = defineFeature({
	id: "slashSearch",
	settings: "general.slashToSearch",
	pages: "www",
	run({ on }) {
		on(document, "keydown", (ev) => {
			if (!isSlashShortcut(ev, { typing: isTyping(ev.target), dialogOpen: isDialogOpen() })) {
				return
			}

			const input = shownSearchInput()

			if (input) {
				ev.preventDefault()
				focus(input)
				return
			}

			// Narrow windows fold the box behind a button.
			const toggle = document.querySelector<HTMLElement>(SEARCH_TOGGLE)

			if (toggle && isShown(toggle)) {
				ev.preventDefault()
				toggle.click()
				requestAnimationFrame(() => {
					const opened = shownSearchInput()
					if (opened) {
						focus(opened)
					}
				})
			}
		})
	},
})
