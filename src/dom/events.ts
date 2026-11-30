import type { Found } from "@/dom/query"

/** The events a target fires, by name, as addEventListener types them. */
export type EventMapOf<T> = T extends Window
	? WindowEventMap
	: T extends Document
		? DocumentEventMap
		: T extends SVGElement
			? SVGElementEventMap
			: T extends Element
				? HTMLElementEventMap
				: GlobalEventHandlersEventMap

export type EventName<T> = keyof EventMapOf<T> & string

/** The event of that name, with currentTarget narrowed to the element handling it. */
export type EventFor<T, K extends EventName<T>, C = T> = EventMapOf<T>[K] & { readonly currentTarget: C }

type Handler = (event: never) => void

interface Delegated {
	type: string
	selector: string
	fn: Handler
	capture: boolean
	listener: EventListener
}

const delegated = new WeakMap<EventTarget, Delegated[]>()

const forget = (target: EventTarget, entry: Delegated): void => {
	const list = delegated.get(target)
	const index = list?.indexOf(entry) ?? -1

	if (list && index !== -1) {
		list.splice(index, 1)
	}
}

/**
 * Adds an event listener; pass options.signal to remove it. With a selector, the listener is
 * delegated: it runs for each element under target matching selector that the event bubbles
 * through, with currentTarget set to that element.
 */
export function on<T extends EventTarget, K extends EventName<T>>(
	target: T,
	type: K,
	fn: (event: EventFor<T, K>) => void,
	options?: AddEventListenerOptions,
): void
export function on<T extends EventTarget, K extends EventName<T>, S extends string>(
	target: T,
	type: K,
	selector: S,
	fn: (event: EventFor<T, K, Found<S>>) => void,
	options?: AddEventListenerOptions,
): void
export function on(
	target: EventTarget,
	type: string,
	selector: string | Handler,
	fn?: Handler | AddEventListenerOptions,
	options?: AddEventListenerOptions,
): void {
	if (typeof selector === "function") {
		target.addEventListener(type, selector as EventListener, fn as AddEventListenerOptions | undefined)
		return
	}

	const callback = fn as Handler
	const once = options?.once === true

	const listener = (event: Event): void => {
		const root = target as Element
		let node = (event.target as Element | null)?.closest?.(selector) ?? null

		if (!node || !root.contains(node)) {
			return
		}

		if (once) {
			off(target, type as never, selector, callback, options)
		}

		do {
			Object.defineProperty(event, "currentTarget", { value: node, configurable: true })

			try {
				;(callback as (event: Event) => void)(event)
			} catch (err) {
				console.error("[btr] event handler failed", err)
			}

			delete (event as { currentTarget?: unknown }).currentTarget

			if (event.cancelBubble) {
				break
			}

			node = node.parentElement?.closest(selector) ?? null
		} while (node && root.contains(node))
	}

	const entry: Delegated = { type, selector, fn: callback, capture: options?.capture === true, listener }
	const list = delegated.get(target)

	if (list) {
		list.push(entry)
	} else {
		delegated.set(target, [entry])
	}

	target.addEventListener(type, listener, { ...options, once: false })
	options?.signal?.addEventListener("abort", () => forget(target, entry), { once: true })
}

/** Removes a listener added by on, with the same type, selector, function and capture. */
export function off<T extends EventTarget>(
	target: T,
	type: EventName<T>,
	fn: Handler,
	options?: EventListenerOptions,
): void
export function off<T extends EventTarget>(
	target: T,
	type: EventName<T>,
	selector: string,
	fn: Handler,
	options?: EventListenerOptions,
): void
export function off(
	target: EventTarget,
	type: string,
	selector: string | Handler,
	fn?: Handler | EventListenerOptions,
	options?: EventListenerOptions,
): void {
	if (typeof selector === "function") {
		target.removeEventListener(type, selector as EventListener, fn as EventListenerOptions | undefined)
		return
	}

	const capture = options?.capture === true
	const list = delegated.get(target)

	if (!list) {
		return
	}

	for (let index = list.length; index--;) {
		const entry = list[index]

		if (
			entry &&
			entry.type === type &&
			entry.selector === selector &&
			entry.fn === fn &&
			entry.capture === capture
		) {
			target.removeEventListener(type, entry.listener, { capture })
			list.splice(index, 1)
		}
	}
}
