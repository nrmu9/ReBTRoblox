// Hidden tabs pause animations, so a timer backs up their end.
const SPARE = 100
const FALLBACK = 400

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Resolves once the element's own running animations end; null when it has none. */
export const afterAnimations = (element: Element): Promise<void> | null => {
	if (document.hidden) {
		return null
	}

	try {
		const animations = element.getAnimations()

		if (!animations.length) {
			return null
		}

		let longest = 0

		for (const animation of animations) {
			const end = animation.effect?.getComputedTiming().endTime
			longest = Math.max(longest, typeof end === "number" && Number.isFinite(end) ? end : FALLBACK)
		}

		// A cancelled animation rejects finished, which counts as ended.
		const ended = Promise.all(animations.map((animation) => animation.finished.catch(() => {})))

		return Promise.race([ended.then(() => {}), wait(longest + SPARE)])
	} catch {
		return wait(FALLBACK)
	}
}

/** Fades an element out, then removes it; resolves once it is gone. */
export const leave = (element: Element | null | undefined): Promise<void> => {
	if (!element?.isConnected) {
		return Promise.resolve()
	}

	if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
		element.classList.add("btr-leaving")
	}

	return removeAfterAnimations(element)
}

/** Removes the element once its animations end, or now when it has none. */
export const removeAfterAnimations = (element: Element): Promise<void> => {
	const animations = afterAnimations(element)

	if (!animations) {
		element.remove()
		return Promise.resolve()
	}

	return animations.then(() => element.remove())
}
