/** The longest of an element's running animations, in milliseconds; 0 when it has none. */
const animationTime = (element: Element): number => {
	const style = getComputedStyle(element)

	if (style.animationName === "none") {
		return 0
	}

	const seconds = (list: string) => list.split(",").map((part) => parseFloat(part) || 0)
	const durations = seconds(style.animationDuration)
	const delays = seconds(style.animationDelay)
	return Math.max(0, ...durations.map((duration, index) => duration + (delays[index] ?? 0))) * 1000
}

/**
 * Closes the way Roblox's dialogs do: each part gets [data-state=closed], whose css plays the exit,
 * and root goes once its own animation ends. Without one, as under reduced motion, it goes at once.
 */
export const exit = (root: Element, parts: readonly Element[] = [root]): Promise<void> => {
	if (!root.isConnected) {
		return Promise.resolve()
	}

	for (const part of parts) {
		part.setAttribute("data-state", "closed")
	}

	const time = document.hidden ? 0 : animationTime(root)

	if (!time) {
		root.remove()
		return Promise.resolve()
	}

	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer)
			root.remove()
			resolve()
		}

		root.addEventListener("animationend", (ev) => ev.target === root && done())
		// Backs up animationend, which a tab hidden mid-exit never fires.
		const timer = setTimeout(done, time + 100)
	})
}
