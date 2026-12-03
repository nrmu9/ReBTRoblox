import { register, type WatchRoot } from "@/dom/watch/engine"
import type { ElementOf } from "@/dom/watch/selector"
import { firstMatch, type WaitOptions } from "@/dom/watch/wait"

export type { ElementOf } from "@/dom/watch/selector"
export type { WatchRoot } from "@/dom/watch/engine"
export type { WaitOptions } from "@/dom/watch/wait"

export interface WatchOptions {
	signal?: AbortSignal | undefined
	/** Only the first match, then it stops. */
	once?: boolean
	/** Only matches inside it; a leading > in the selector means its direct children. */
	root?: WatchRoot
	/** False skips the elements already there. */
	existing?: boolean
	/** True doesn't wait for React to take over the page: only for changes to classes and styles. */
	early?: boolean
}

export type Stop = () => void

const noop: Stop = () => {}

/**
 * Calls fn once for every element matching selector, now and as they appear, until the signal
 * aborts or the returned function is called. The element type follows the selector's tag
 * ("img.x" gives an HTMLImageElement), or name it: watch<HTMLAnchorElement>(".link", ...).
 */
export function watch<S extends string>(
	selector: S,
	fn: (element: ElementOf<S>) => void,
	options?: WatchOptions,
): Stop
export function watch<E extends Element>(
	selector: string,
	fn: (element: E) => void,
	options?: WatchOptions,
): Stop
export function watch(selector: string, fn: (element: Element) => void, options: WatchOptions = {}): Stop {
	const { signal, ...rest } = options

	if (signal?.aborted) {
		return noop
	}

	const dispose = register(selector, fn, rest)

	const stop = (): void => {
		dispose()
		signal?.removeEventListener("abort", stop)
	}

	signal?.addEventListener("abort", stop, { once: true })
	return stop
}

/** The first element matching selector, or null when the signal aborts or the wait times out. */
export function waitFor<S extends string>(selector: S, options?: WaitOptions): Promise<ElementOf<S> | null>
export function waitFor<E extends Element>(selector: string, options?: WaitOptions): Promise<E | null>
export function waitFor(selector: string, options: WaitOptions = {}): Promise<Element | null> {
	return firstMatch(selector, options)
}

/** A MutationObserver on target that disconnects when the signal aborts. Returns the disconnect. */
export const observe = (
	target: Node,
	options: MutationObserverInit,
	fn: (records: MutationRecord[], observer: MutationObserver) => void,
	{ signal }: { signal?: AbortSignal | undefined } = {},
): Stop => {
	if (signal?.aborted) {
		return noop
	}

	const observer = new MutationObserver(fn)
	observer.observe(target, options)

	const stop = (): void => {
		observer.disconnect()
		signal?.removeEventListener("abort", stop)
	}

	signal?.addEventListener("abort", stop, { once: true })
	return stop
}
