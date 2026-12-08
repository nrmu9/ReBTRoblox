import { register, type WatchRoot } from "@/dom/watch/engine"
import type { ElementOf } from "@/dom/watch/selector"
import { firstMatch, type WaitOptions } from "@/dom/watch/wait"

export type { ElementOf } from "@/dom/watch/selector"
export type { WatchRoot } from "@/dom/watch/engine"
export type { WaitOptions } from "@/dom/watch/wait"

export interface WatchOptions {
	signal?: AbortSignal | undefined
	once?: boolean
	/** A leading > in the selector matches its direct children. */
	root?: WatchRoot
	/** Skips waiting for React hydration. Only safe for class and style changes. */
	early?: boolean
	/**
	 * Also finds elements that start matching after they were added, through a class, attribute or state change.
	 * Costs a CSS animation on every match, which replaces the element's own.
	 */
	late?: boolean
}

export type Stop = () => void

const noop: Stop = () => {}

/**
 * Calls fn once for each matching element, now and as they appear. Stops when the signal aborts or
 * the returned function runs. The element type follows the selector's tag, so "img.x" gives an
 * HTMLImageElement. A type argument also works, as in watch<HTMLAnchorElement>(".link", ...).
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

/** Null when the signal aborts or the wait times out. */
export function waitFor<S extends string>(selector: S, options?: WaitOptions): Promise<ElementOf<S> | null>
export function waitFor<E extends Element>(selector: string, options?: WaitOptions): Promise<E | null>
export function waitFor(selector: string, options: WaitOptions = {}): Promise<Element | null> {
	return firstMatch(selector, options)
}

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
