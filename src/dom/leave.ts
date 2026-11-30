/** Fades an element out, then removes it; resolves once it is gone. */
export const leave = (element: Element | null | undefined): Promise<void> => {
	if (!element?.isConnected) {
		return Promise.resolve()
	}

	return new Promise((resolve) => {
		const remove = () => {
			element.remove()
			resolve()
		}

		if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
			remove()
			return
		}

		element.classList.add("btr-leaving")
		element.addEventListener("animationend", remove, { once: true })
		// A hidden tab never runs the animation, so a timer backs it up.
		setTimeout(remove, 400)
	})
}
