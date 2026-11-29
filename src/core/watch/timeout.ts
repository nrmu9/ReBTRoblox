/** Long enough for any page to render; it only stops waits nobody stopped. */
export const DEFAULT_WAIT = 5 * 60_000

/**
 * Calls fn after ms of the tab being visible: hidden tabs skip rendering and lazy sections, so
 * their time doesn't count. Returns a cancel function.
 */
export const visibleTimeout = (ms: number, fn: () => void): (() => void) => {
	if (ms === Infinity) {
		return () => {}
	}

	let left = ms
	let started = 0
	let timer: ReturnType<typeof setTimeout> | undefined

	const pause = (): void => {
		if (timer !== undefined) {
			clearTimeout(timer)
			timer = undefined
			left -= performance.now() - started
		}
	}

	const resume = (): void => {
		if (timer === undefined) {
			started = performance.now()
			timer = setTimeout(done, Math.max(0, left))
		}
	}

	const onVisibility = (): void => (document.visibilityState === "hidden" ? pause() : resume())

	const cancel = (): void => {
		pause()
		document.removeEventListener("visibilitychange", onVisibility)
	}

	const done = (): void => {
		timer = undefined
		cancel()
		fn()
	}

	document.addEventListener("visibilitychange", onVisibility)
	onVisibility()

	return cancel
}
