import { MINUTE } from "@/util/time"

/** Long enough for any page to render. It only ends waits nobody else stopped. */
export const DEFAULT_WAIT = 5 * MINUTE

/**
 * Calls fn after ms of visible time. Hidden tabs skip rendering and lazy sections, so their time
 * doesn't count. Returns a cancel function.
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
