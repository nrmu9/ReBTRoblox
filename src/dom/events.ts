import { closestTo, nodeOf, type Found } from "@/dom/query"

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

export type EventFor<T, K extends EventName<T>, C = T> = EventMapOf<T>[K] & { readonly currentTarget: C }

/** The overloads give each handler its own event type, so the implementations see plain events. */
type Listener = (event: Event) => void

interface Delegated {
	type: string
	selector: string
	fn: Listener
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

const undelegate = (
	target: EventTarget,
	type: string,
	selector: string,
	fn: unknown,
	capture: boolean,
): void => {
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

/**
 * With a selector the listener is delegated. It runs for each matching element under target that
 * the event bubbles through, with currentTarget set to that element.
 */
export function on<T extends EventTarget, K extends EventName<T>>(
	target: T,
	type: K,
	fn: (event: EventFor<T, K>) => void,
	options?: AddEventListenerOptions,
): void
export function on<T extends Node, K extends EventName<T>, S extends string>(
	target: T,
	type: K,
	selector: S,
	fn: (event: EventFor<T, K, Found<S>>) => void,
	options?: AddEventListenerOptions,
): void
export function on(
	target: EventTarget,
	type: string,
	selector: string | Listener,
	fn?: Listener | AddEventListenerOptions,
	options?: AddEventListenerOptions,
): void {
	if (typeof selector === "function") {
		target.addEventListener(type, selector, typeof fn === "function" ? undefined : fn)
		return
	}

	const root = nodeOf(target)

	if (!root || typeof fn !== "function") {
		throw new TypeError("A delegated listener needs a node and a handler")
	}

	const capture = options?.capture === true
	const once = options?.once === true

	const listener = (event: Event): void => {
		let node = closestTo(event.target, selector)

		if (!node || !root.contains(node)) {
			return
		}

		if (once) {
			undelegate(target, type, selector, fn, capture)
		}

		do {
			Object.defineProperty(event, "currentTarget", { value: node, configurable: true })

			try {
				fn(event)
			} catch (err) {
				console.error("[btr] event handler failed", err)
			}

			Reflect.deleteProperty(event, "currentTarget")

			if (event.cancelBubble) {
				break
			}

			node = node.parentElement?.closest(selector) ?? null
		} while (node && root.contains(node))
	}

	const entry: Delegated = { type, selector, fn, capture, listener }
	const list = delegated.get(target)

	if (list) {
		list.push(entry)
	} else {
		delegated.set(target, [entry])
	}

	target.addEventListener(type, listener, { ...options, once: false })
	options?.signal?.addEventListener("abort", () => forget(target, entry), { once: true })
}

/** Matches on type, selector, function and capture. */
export function off<T extends EventTarget, K extends EventName<T>>(
	target: T,
	type: K,
	fn: (event: EventFor<T, K>) => void,
	options?: EventListenerOptions,
): void
export function off<T extends EventTarget, K extends EventName<T>, S extends string>(
	target: T,
	type: K,
	selector: S,
	fn: (event: EventFor<T, K, Found<S>>) => void,
	options?: EventListenerOptions,
): void
export function off(
	target: EventTarget,
	type: string,
	selector: string | Listener,
	fn?: Listener | EventListenerOptions,
	options?: EventListenerOptions,
): void {
	if (typeof selector === "function") {
		target.removeEventListener(type, selector, typeof fn === "function" ? undefined : fn)
		return
	}

	undelegate(target, type, selector, fn, options?.capture === true)
}
