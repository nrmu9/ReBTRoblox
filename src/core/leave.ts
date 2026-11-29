export const leave = (element: Element | null | undefined): void => {
	if (!element?.isConnected || element.classList.contains("btr-leaving")) {
		return
	}

	if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
		element.remove()
		return
	}

	element.classList.add("btr-leaving")
	element.addEventListener("animationend", () => element.remove(), { once: true })
	// A hidden tab never runs the animation, so a timer backs it up.
	setTimeout(() => element.remove(), 400)
}
