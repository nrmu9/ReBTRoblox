import { onBatch } from "@/dom/watch/engine"

/** This document's navigation timing. Null where there is none, as in Node. */
const isNavigation = (entry: PerformanceEntry): entry is PerformanceNavigationTiming =>
	entry.entryType === "navigation"

export const navigationEntry = (): PerformanceNavigationTiming | null =>
	performance.getEntriesByType("navigation").find(isNavigation) ?? null

export const nextMicrotask = <A extends unknown[]>(fn: (...args: A) => void, ...args: A): void =>
	queueMicrotask(() => fn(...args))

export interface DomListener {
	connected: boolean
	disconnect(): void
}

export const onDomChanged = (callback: () => void): DomListener => {
	const stop = onBatch(callback)

	return {
		connected: true,
		disconnect() {
			this.connected = false
			stop()
		},
	}
}

const canScrollBy = (element: HTMLElement, delta: number, vertical: boolean): boolean => {
	const overflow = getComputedStyle(element)[vertical ? "overflowY" : "overflowX"]

	if (overflow !== "auto" && overflow !== "scroll") {
		return false
	}

	const position = vertical ? element.scrollTop : element.scrollLeft
	const room = vertical
		? element.scrollHeight - element.clientHeight
		: element.scrollWidth - element.clientWidth

	return delta < 0 ? position > 0 : position < room - 1
}

// Positive is down or right.
const SCROLL_KEYS: Record<string, number> = {
	ArrowDown: 1,
	ArrowUp: -1,
	PageDown: 1,
	PageUp: -1,
	End: 1,
	Home: -1,
	" ": 1,
}

/** Locks scrolling without overflow on <html>, which makes Firefox relayout the whole page. */
export const trapScroll = (root: HTMLElement, options: { covers?: boolean } = {}): void => {
	if (options.covers) {
		const onKey = (ev: KeyboardEvent) => {
			if (!root.isConnected) {
				document.removeEventListener("keydown", onKey, true)
				return
			}

			const direction = SCROLL_KEYS[ev.key]

			if (
				!direction ||
				ev.defaultPrevented ||
				ev.altKey ||
				ev.ctrlKey ||
				ev.metaKey ||
				!root.classList.contains("btr-settings-open") ||
				getComputedStyle(root).display === "none"
			) {
				return
			}

			const target = ev.target instanceof Element ? ev.target : null

			if (
				target?.closest("input, textarea, select, [contenteditable]") ||
				(ev.key === " " &&
					target?.closest("button, a, summary, [role=button], [role=switch], [role=tab]"))
			) {
				return
			}

			for (
				let element = target && root.contains(target) ? target : null;
				element;
				element = element.parentElement
			) {
				if (element instanceof HTMLElement && canScrollBy(element, direction, true)) {
					return
				}

				if (element === root) {
					break
				}
			}

			ev.preventDefault()
		}

		document.addEventListener("keydown", onKey, true)
	}

	root.addEventListener(
		"wheel",
		(ev: WheelEvent) => {
			// Ctrl+wheel zooms the page.
			if (ev.ctrlKey || ev.defaultPrevented) {
				return
			}

			const vertical = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX)
			const delta = vertical ? ev.deltaY : ev.deltaX

			for (
				let element = ev.target instanceof Element ? ev.target : null;
				element;
				element = element.parentElement
			) {
				if (element instanceof HTMLElement && canScrollBy(element, delta, vertical)) {
					return
				}

				if (element === root) {
					break
				}
			}

			ev.preventDefault()
		},
		{ passive: false },
	)
}
