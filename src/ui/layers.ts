import { nodeOf } from "@/dom/query"
import { createLayerStack, trapTarget } from "@/ui/layerStack"

type EscapeHandler = (ev: KeyboardEvent) => void

const escapes = createLayerStack<EscapeHandler>()
let listening = false
let escapeTaken = false

/** Our open modal <dialog>s, newest last. */
const modals: HTMLDialogElement[] = []
/** Where focus goes back to from a modal fading out, which keeps it until it has left the top layer. */
const fadingFocus = new WeakMap<Element, () => void>()
/** Roblox's dialogs opened over ours, which then step out of the top layer for them. */
const robloxModals = new Set<Element>()

/** A Roblox dialog over ours gets Escape unless the focus is in one of ours. */
const robloxOnTop = () =>
	robloxModals.size > 0 && !modals.some((host) => host.contains(document.activeElement))

const onKey = (ev: KeyboardEvent) => {
	// Untrusted ones are Roblox's menus closing themselves and must reach them.
	if (ev.key !== "Escape" || !ev.isTrusted || ev.defaultPrevented || robloxOnTop()) {
		return
	}

	const top = escapes.top()

	if (top) {
		ev.preventDefault()
		ev.stopPropagation()
		top(ev)
		// The same key must not also close a <dialog>, should the browser still send it cancel.
		escapeTaken = true
		setTimeout(() => (escapeTaken = false))
	}
}

/**
 * Escape goes only to the newest of ReBTRoblox's open dialogs, menus and modals.
 * Returns the removal. The signal also removes it.
 */
export const onEscape = (handler: EscapeHandler, signal?: AbortSignal): (() => void) => {
	if (!listening) {
		listening = true
		// Capture so it comes before Roblox's own handlers for whatever is underneath.
		document.addEventListener("keydown", onKey, true)
	}

	const remove = escapes.push(handler)
	signal?.addEventListener("abort", remove, { once: true })
	return remove
}

const TABBABLE = "a[href], button, input, select, textarea, [tabindex]"

export const tabStops = (root: ParentNode): HTMLElement[] =>
	Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
		(element) =>
			element.tabIndex >= 0 &&
			!("disabled" in element && element.disabled === true) &&
			element.getClientRects().length > 0,
	)

export const trapFocus = (root: HTMLElement, signal: AbortSignal): void => {
	root.addEventListener(
		"keydown",
		(ev: KeyboardEvent) => {
			if (ev.key !== "Tab" || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) {
				return
			}

			const stops = tabStops(root)
			const target = trapTarget(
				stops.length,
				stops.findIndex((stop) => stop === document.activeElement),
				ev.shiftKey,
			)

			if (target !== null) {
				ev.preventDefault()
				;(stops[target] ?? root).focus()
			}
		},
		{ signal },
	)
}

/**
 * Call the result to put focus back where it is now. Focus in a menu that has since closed goes to
 * the button that opened it, found by its aria-controls. Focus in a modal still fading out goes where
 * that modal would have put it.
 */
export const rememberFocus = (): (() => void) => {
	const before = document.activeElement
	const fading = before?.closest("dialog.btr-layer")
	const handed = fading && fadingFocus.get(fading)

	if (handed) {
		return handed
	}

	let opener: Element | null = null

	for (let node = before?.closest("[id]"); node && !opener; node = node.parentElement?.closest("[id]")) {
		opener = document.querySelector(`[aria-controls="${CSS.escape(node.id)}"]`)
	}

	return () => {
		const target = before?.isConnected ? before : opener

		if (target instanceof HTMLElement && target !== document.body && target.isConnected) {
			target.focus({ preventScroll: true })
		}
	}
}

export const onOutsidePress = (
	inside: readonly Element[],
	callback: (ev: PointerEvent) => void,
	signal: AbortSignal,
): void => {
	document.addEventListener(
		"pointerdown",
		(ev: PointerEvent) => {
			if (!inside.some((element) => element.contains(nodeOf(ev.target)))) {
				callback(ev)
			}
		},
		{ capture: true, signal },
	)
}

/** Where a popup goes: inside the modal its anchor is in, or the newest one, as the rest of the page is inert. */
export const layerParent = (anchor?: Element | null): HTMLElement =>
	anchor?.closest<HTMLElement>("dialog.btr-layer") ??
	modals.at(-1) ??
	document.body ??
	document.documentElement

/**
 * Shows element as a manual popover, in the top layer above the page and the modal it opened from.
 * Moving or removing it hides it.
 */
export const showPopup = (
	element: HTMLElement,
	anchor?: Element | null,
	parent = layerParent(anchor),
): void => {
	if (element.parentNode !== parent) {
		parent.append(element)
	}

	element.setAttribute("popover", "manual")
	element.classList.add("btr-popup")

	if (!element.matches(":popover-open")) {
		element.showPopover()
	}
}

/** Shown again inside the newest modal, the notices sit above it and can still be pressed. */
const raiseToasts = () => {
	const area = document.querySelector<HTMLElement>(".btr-toasts")

	if (area?.matches(":popover-open")) {
		area.hidePopover()
	}

	if (area) {
		showPopup(area)
	}
}

const ROBLOX_MODAL = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], .modal'
// Roblox adds its 2-step frame hidden and shows it once loaded.
const ROBLOX_CHALLENGE = "iframe#challenge-frame"
const OURS = "dialog.btr-layer, [popover]"

let robloxWatcher: MutationObserver | null = null
let yielded = false
let focusBeforeYield: Element | null = null

/** Modal, unless a dialog of Roblox's is over ours. */
const showHost = (host: HTMLDialogElement) => {
	if (yielded) {
		host.show()
	} else {
		host.showModal()
	}
}

/** A modal of Roblox's opened over ours, such as its verification, has to stay usable. */
const yieldToRoblox = (yielding: boolean) => {
	yielded = yielding

	if (yielding) {
		focusBeforeYield = document.activeElement
	}

	for (const host of modals) {
		host.close()
		showHost(host)
	}

	if (!yielding && focusBeforeYield instanceof HTMLElement && focusBeforeYield.isConnected) {
		focusBeforeYield.focus({ preventScroll: true })
	}

	raiseToasts()
}

const onPageChange = (records: MutationRecord[]) => {
	for (const record of records) {
		if (record.target instanceof Element && record.target.closest(OURS)) {
			continue
		}

		record.addedNodes.forEach((node) => {
			if (!(node instanceof Element) || node.closest(OURS)) {
				return
			}

			const found = node.matches(ROBLOX_MODAL) ? node : node.querySelector(ROBLOX_MODAL)
			const challenge = node.matches(ROBLOX_CHALLENGE) ? node : node.querySelector(ROBLOX_CHALLENGE)

			// Templates added hidden aren't open.
			if (found?.getClientRects().length) {
				robloxModals.add(found)
			}

			if (challenge) {
				robloxModals.add(challenge)
			}
		})
	}

	robloxModals.forEach((node) => node.isConnected || robloxModals.delete(node))

	if (yielded !== robloxModals.size > 0) {
		yieldToRoblox(!yielded)
	}
}

/** A <dialog> that only lifts what it holds into the top layer. A close request from the browser runs onCancel. */
export const modalHost = (onCancel: () => void): HTMLDialogElement => {
	const host = document.createElement("dialog")
	host.className = "btr-layer"
	// What it holds is the labelled dialog.
	host.setAttribute("role", "none")
	host.addEventListener("cancel", (ev) => {
		ev.preventDefault()

		if (!escapeTaken) {
			onCancel()
		}
	})
	// A close request the page may not cancel closes it at once. It is shown again to close our way.
	host.addEventListener("close", () => {
		if (modals.includes(host) && !host.open) {
			showHost(host)
			onCancel()
		}
	})
	return host
}

/** Shows the host as a modal, above Roblox's layers with the page under it inert. One already open comes to the top. */
export const openModalHost = (host: HTMLDialogElement): void => {
	if (!host.isConnected) {
		document.body.append(host)
	}

	const focused = host.contains(document.activeElement) ? document.activeElement : null
	const index = modals.indexOf(host)
	fadingFocus.delete(host)

	if (index >= 0 && index < modals.length - 1) {
		modals.splice(index, 1)
		host.close()
	}

	if (!modals.includes(host)) {
		modals.push(host)
	}

	if (!host.open) {
		showHost(host)
	}

	if (focused instanceof HTMLElement && focused !== document.activeElement) {
		focused.focus({ preventScroll: true })
	}

	if (!robloxWatcher) {
		robloxWatcher = new MutationObserver(onPageChange)
		robloxWatcher.observe(document.body, { childList: true, subtree: true })
	}

	raiseToasts()
}

export const closeModalHost = (host: HTMLDialogElement): void => {
	const index = modals.indexOf(host)

	if (index >= 0) {
		modals.splice(index, 1)
	}

	// Before it goes, or the notices inside would go with it.
	raiseToasts()
	host.close()
	host.remove()

	if (!modals.length) {
		robloxWatcher?.disconnect()
		robloxWatcher = null
		robloxModals.clear()
		yielded = false
	}
}

/**
 * Closes the host once its fade ends, unless it was opened again meanwhile. The page is inert until
 * then, so restore runs after, when the focus was in the host or got lost.
 */
export const fadeOutModalHost = (host: HTMLDialogElement, fade: Promise<void>, restore: () => void) => {
	fadingFocus.set(host, restore)

	return fade.then(() => {
		if (fadingFocus.get(host) !== restore) {
			return
		}

		fadingFocus.delete(host)
		const focus = document.activeElement
		const hadFocus = !focus || focus === document.body || host.contains(focus)
		closeModalHost(host)

		if (hadFocus) {
			restore()
		}
	})
}
