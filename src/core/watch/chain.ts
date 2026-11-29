// The older chainable $watch / $watchAll, kept as wrappers over @/core/watch until callers move.

import { watch as watchElements } from "@/core/watch"
import { firstMatch } from "@/core/watch/wait"
import { onDomChanged } from "@/core/dom"

export interface WatchProps {
	continuous?: boolean
	/** Stops the watch; a one-shot wait then never calls back. */
	signal?: AbortSignal | undefined
	/** One-shot waits only, as in waitFor: default 5 minutes of the tab being visible. */
	timeout?: number
}

type Filter = ((element: Element) => boolean) | null
type Callback = (...elements: any[]) => void

export interface Watcher {
	targetPromise: Promise<any>
	finishPromise: Promise<any> | null
	parent: Watcher | null

	$watch(
		selector: string | string[],
		filter?: Filter | Callback,
		callback?: Callback | WatchProps,
		props?: WatchProps,
	): Watcher
	$watchAll<T extends Element = HTMLElement>(
		selector: string,
		callback: (element: T, stop: () => void) => void,
		props?: WatchProps,
	): Watcher
	$then(callback?: (target: any) => void): Watcher
	$back(): Watcher
	$promise(): Promise<any>
}

// A fragment is its own root; falling back to the page would watch everything.
const rootOf = (target: any): Element | Document =>
	target instanceof Document ? (target.documentElement ?? document) : target

const makeWatcher = (
	targetPromise: Promise<any>,
	finishPromise: Promise<any> | null,
	parent: Watcher | null,
): Watcher => ({
	targetPromise,
	finishPromise,
	parent,

	$watch(...args) {
		const next = this.targetPromise.then((target) => (watch as any)(target, ...args).finishPromise)
		return makeWatcher(this.targetPromise, next, this.parent)
	},

	$watchAll(...args) {
		void this.targetPromise.then((target) => (watchAll as any)(target, ...args))
		return this
	},

	$then(callback) {
		const next = makeWatcher(this.finishPromise ?? this.targetPromise, null, this)
		if (callback) {
			void next.targetPromise.then(callback)
		}
		return next
	},

	$back() {
		if (!this.parent) {
			throw new Error("Cannot call $back on a top level watcher")
		}
		return this.parent
	},

	$promise() {
		return this.finishPromise ?? this.targetPromise
	},
})

const never = new Promise<never>(() => {})

/** @deprecated use watch or waitFor from @/core/watch */
export const watch = (
	target: any,
	selectors: string | string[],
	filter?: Filter | Callback,
	callback?: Callback | WatchProps,
	props?: WatchProps,
): Watcher => {
	if (typeof callback !== "function") {
		props = callback as WatchProps
		callback = filter as Callback
		filter = null
	}

	const root = rootOf(target)
	const list = Array.isArray(selectors) ? selectors : [selectors]
	const test = filter as Filter
	const done = callback as Callback | undefined
	const signal = props?.signal

	let finishPromise: Promise<any> | null = null

	if (props?.continuous) {
		if (list.length !== 1) {
			throw new TypeError("Multiple selectors with continuous watch")
		}

		// Delivery can be synchronous, so stop can't call a const assigned after it.
		let dispose: (() => void) | null = null
		let stopped = false

		const stop = (): void => {
			stopped = true
			dispose?.()
		}

		dispose = watchElements(
			list[0],
			(element) => {
				if (stopped || (test && !test(element))) {
					return
				}

				try {
					done?.(element, stop)
				} catch (err) {
					console.error("[btr] watch callback failed", err)
				}
			},
			{ root, signal },
		)

		if (stopped) {
			dispose()
		}
	} else {
		const options = {
			root,
			signal,
			...(props?.timeout === undefined ? {} : { timeout: props.timeout }),
		}

		const found = list.map((selector) => firstMatch(selector, options, test ?? undefined))

		finishPromise = Promise.all(found).then((elements) => {
			if (elements.includes(null)) {
				return never
			}

			if (done) {
				try {
					done(...elements)
				} catch (err) {
					console.error("[btr] watch callback failed", err)
				}
			}

			return elements[0]
		})
	}

	return makeWatcher(Promise.resolve(target), finishPromise, null)
}

/** @deprecated use watch from @/core/watch */
export const watchAll = (
	target: any,
	selector: string,
	callback: (element: Element) => void,
	props: WatchProps = {},
): Watcher => watch(target, selector.trim(), null, callback, { ...props, continuous: true })

export const onRemove = (target: Node, callback: () => void) => {
	if (!document.contains(target)) {
		return callback()
	}

	const listener = onDomChanged(() => {
		if (!document.contains(target)) {
			listener.disconnect()
			callback()
		}
	})

	return listener
}
