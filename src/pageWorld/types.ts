// Shapes of the page's own objects, such as Roblox's React, Angular and globals, as far as this code reads them.

/** One of the page's functions, called with whatever it was called with. */
export type PageFn = (this: unknown, ...args: unknown[]) => unknown

/** A Proxy apply trap: the original, its this, and its arguments, which the trap may change. */
export type ApplyTrap = (target: PageFn, thisArg: unknown, args: unknown[]) => unknown

export type Props = { [key: string]: unknown; children?: unknown; className?: unknown; id?: unknown }

export interface ReactElement {
	type: unknown
	key?: unknown
	props: Props
}

export interface Ref<T> {
	current: T
}

export type SetState<S> = (value: S | ((previous: S) => S)) => void

export interface ReactLike {
	createElement(type: unknown, props?: object | null, ...children: unknown[]): ReactElement
	useState<S>(initial: S | (() => S)): [S, SetState<S>]
	useState<S = undefined>(): [S | undefined, SetState<S | undefined>]
	useEffect(effect: () => unknown, deps?: readonly unknown[]): void
	useRef<T>(initial: T): Ref<T>
	useRef<T = undefined>(): Ref<T | undefined>
	useCallback<F extends (...args: never[]) => unknown>(fn: F, deps: readonly unknown[]): F
	useMemo<T>(fn: () => T, deps: readonly unknown[]): T
	/** React 18 and later. */
	useSyncExternalStore?<T>(
		subscribe: (onChange: () => void) => () => void,
		getSnapshot: () => T,
		getServerSnapshot?: () => T,
	): T
	Fragment: unknown
}

/** The props of a React element built or matched here, read as unknown. */
export const isElement = (value: unknown): value is ReactElement =>
	typeof value === "object" && value !== null && "props" in value && !!value.props

/** A string, or undefined for anything else: Roblox's props are unchecked. */
export const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

/** A plain object's fields, for reading Roblox's values without trusting their shape. */
export const fields = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined

/** A React fiber, as far as walking up from a DOM node to its components' props goes. */
export interface Fiber {
	memoizedProps?: Record<string, unknown> | null
	return: Fiber | null
	alternate?: Fiber | null
}

// One per copy of react-dom on the page, so the last one found is tried first.
let fiberKey = ""

/** The fiber React keeps on a DOM node it rendered, under a per-root random key. */
export const fiberOf = (node: object | null | undefined): Fiber | null => {
	if (!node) {
		return null
	}

	const record = node as Record<string, unknown>

	if (fiberKey && record[fiberKey]) {
		return record[fiberKey] as Fiber
	}

	const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"))

	if (!key) {
		return null
	}

	fiberKey = key
	return record[key] as Fiber
}
