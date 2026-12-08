import { injectScript } from "@/platform/messaging"
import { observe } from "@/dom/watch"
import { on } from "@/dom/events"

/** A null text leaves the element as is. The observer runs before paint, so Roblox's own text is never seen. */
export const keepText = (
	elem: HTMLElement,
	getText: () => string | null,
	attributeFilter?: string[],
	signal?: AbortSignal,
) => {
	const apply = () => {
		const text = getText()

		// Only write to a leaf. Never write over something that holds markup.
		if (text !== null && elem.childElementCount === 0 && elem.textContent !== text) {
			elem.textContent = text
		}
	}

	const options = {
		...(attributeFilter ? { attributes: true, attributeFilter } : {}),
		characterData: true,
		childList: true,
		subtree: true,
	}

	observe(elem, options, apply, { signal })
	apply()
}

export function onMouseEnter(
	element: HTMLElement,
	selector: string | ((el: HTMLElement) => void),
	callback: (element: HTMLElement) => void,
) {
	if (typeof selector === "function") {
		on(element, "mouseenter", () => selector(element))
		return
	}

	let hovering = false

	on(element, "mouseover", selector, (event: Event) => {
		if (!hovering) {
			hovering = true

			const currentTarget = event.currentTarget as HTMLElement
			on(
				currentTarget,
				"mouseleave",
				() => {
					hovering = false
				},
				{ once: true },
			)

			callback(currentTarget)
		}
	})
}

let redirectIndexCounter = 0
export const redirectEvents = (from: HTMLElement, to: HTMLElement, bubbles = false) => {
	const redirectIndex = redirectIndexCounter
	redirectIndexCounter += 2

	from.dataset["redirectEvents"] = String(redirectIndex)
	to.dataset["redirectEvents"] = String(redirectIndex + 1)

	injectScript.call(
		"redirectEvents",
		`[data-redirect-events="${redirectIndex}"]`,
		`[data-redirect-events="${redirectIndex + 1}"]`,
		bubbles,
	)
}
