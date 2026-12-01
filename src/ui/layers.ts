import { createLayerStack, trapTarget } from "@/ui/layerStack"

type EscapeHandler = (ev: KeyboardEvent) => void

const escapes = createLayerStack<EscapeHandler>()
let listening = false

const onKey = (ev: KeyboardEvent) => {
	// Untrusted ones are Roblox's menus closing themselves, and must reach them.
	if (ev.key !== "Escape" || !ev.isTrusted || ev.defaultPrevented) {
		return
	}

	const top = escapes.top()

	if (top) {
		ev.preventDefault()
		ev.stopPropagation()
		top(ev)
	}
}

/**
 * Escape goes to the newest of ReBTRoblox's open dialogs, menus and modals only. Returns the
 * removal; the signal, if given, removes it too.
 */
export const onEscape = (handler: EscapeHandler, signal?: AbortSignal): (() => void) => {
	if (!listening) {
		listening = true
		// Capture, so it comes before Roblox's own handlers for whatever is underneath.
		document.addEventListener("keydown", onKey, true)
	}

	const remove = escapes.push(handler)
	signal?.addEventListener("abort", remove, { once: true })
	return remove
}

const TABBABLE = "a[href], button, input, select, textarea, [tabindex]"

/** The elements Tab stops at, in order. */
export const tabStops = (root: ParentNode): HTMLElement[] =>
	Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
		(element) =>
			element.tabIndex >= 0 &&
			!(element as HTMLButtonElement).disabled &&
			element.getClientRects().length > 0,
	)

/** Keeps Tab and Shift+Tab inside root until the signal aborts. */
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
				stops.indexOf(document.activeElement as HTMLElement),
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
 * the button that opened it, found by its aria-controls.
 */
export const rememberFocus = (): (() => void) => {
	const before = document.activeElement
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

/** Calls back on a press outside all of the given elements, until the signal aborts. */
export const onOutsidePress = (
	inside: readonly Element[],
	callback: (ev: PointerEvent) => void,
	signal: AbortSignal,
): void => {
	document.addEventListener(
		"pointerdown",
		(ev: PointerEvent) => {
			if (!inside.some((element) => element.contains(ev.target as Node))) {
				callback(ev)
			}
		},
		{ capture: true, signal },
	)
}
