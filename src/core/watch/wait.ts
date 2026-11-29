import { register, type WatchRoot } from "@/core/watch/engine"
import { DEFAULT_WAIT, visibleTimeout } from "@/core/watch/timeout"

export interface WaitOptions {
	signal?: AbortSignal | undefined
	root?: WatchRoot
	/** Milliseconds; Infinity waits until the signal. Default: 5 minutes of the tab being visible. */
	timeout?: number
}

const noop = (): void => {}

/** The first match that passes test, or null on abort or timeout. */
export const firstMatch = (
	selector: string,
	{ signal, root, timeout }: WaitOptions,
	test?: (element: Element) => boolean,
): Promise<Element | null> => {
	if (signal?.aborted) {
		return Promise.resolve(null)
	}

	return new Promise((resolve) => {
		let settled = false
		let stop = noop
		let cancelTimer = noop

		const finish = (element: Element | null): void => {
			if (settled) {
				return
			}

			settled = true
			stop()
			cancelTimer()
			signal?.removeEventListener("abort", onAbort)
			resolve(element)
		}

		const onAbort = (): void => finish(null)

		// Delivery can be synchronous, so finish may already have run when register returns.
		const handler = (element: Element): void => {
			if (!test || test(element)) {
				finish(element)
			}
		}

		stop = register(selector, handler, {
			once: !test,
			...(root ? { root } : {}),
		})

		if (settled) {
			stop()
			return
		}

		if (timeout === undefined) {
			cancelTimer = visibleTimeout(DEFAULT_WAIT, () => finish(null))
		} else if (timeout !== Infinity) {
			const timer = setTimeout(() => finish(null), timeout)
			cancelTimer = () => clearTimeout(timer)
		}

		signal?.addEventListener("abort", onAbort, { once: true })
	})
}
