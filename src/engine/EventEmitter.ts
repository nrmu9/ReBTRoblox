// Listeners live in a WeakMap, so subclasses can use any instance property name.

/** Each event's name and its listeners' arguments; the default allows any name and arguments. */
export type EventArgs = Record<string, unknown[]>

/** An untyped emitter takes listeners of any shape, as the arguments aren't known. */
export type ListenerOf<E extends EventArgs, K extends keyof E> = string extends keyof E
	? (...args: never[]) => void
	: (...args: E[K]) => void

type Listener = (...args: unknown[]) => void

interface ListenerOptions {
	once?: boolean
}

interface Registration {
	fn: Listener
	opt: ListenerOptions
}

interface EventProps {
	listeners: Record<string, Registration[] | undefined>
}

const EventMap = new WeakMap<object, EventProps>()

function getEventProps(item: object, init: true): EventProps
function getEventProps(item: object, init?: boolean): EventProps | null
function getEventProps(item: object, init?: boolean): EventProps | null {
	const existing = EventMap.get(item)
	if (existing) {
		return existing
	}

	if (init) {
		const props: EventProps = { listeners: {} }
		EventMap.set(item, props)
		return props
	}

	return null
}

export class EventEmitter<E extends EventArgs = EventArgs> {
	on<K extends keyof E & string>(eventName: K, fn: ListenerOf<E, K>, opt: ListenerOptions = {}): this {
		const props = getEventProps(this, true)
		const listeners = (props.listeners[eventName] ??= [])

		listeners.push({ fn: fn as Listener, opt })

		return this
	}

	once<K extends keyof E & string>(eventName: K, fn: ListenerOf<E, K>, opt: ListenerOptions = {}): this {
		opt.once = true
		return this.on(eventName, fn, opt)
	}

	off<K extends keyof E & string>(eventName: K, fn: ListenerOf<E, K>): this {
		const props = getEventProps(this)
		const listeners = props?.listeners[eventName]
		if (!listeners) {
			return this
		}

		for (let i = listeners.length; i--;) {
			if (listeners[i]?.fn === fn) {
				const last = listeners.pop()

				if (last && i < listeners.length) {
					listeners[i] = last
				}
			}
		}

		return this
	}

	trigger<K extends keyof E & string>(eventName: K, ...args: E[K]): void {
		const props = getEventProps(this)
		const listeners = props?.listeners[eventName]
		if (!listeners) {
			return
		}

		for (const x of listeners.slice()) {
			if (x.opt.once) {
				listeners.splice(listeners.indexOf(x), 1)
			}

			x.fn(...args)
		}
	}
}
