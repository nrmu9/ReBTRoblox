// The DOM and ES typings give some values as any. Read through these they are unknown, so they are checked before use.

/** target[key] for a field typed as any, such as history.state or AbortSignal.reason. */
export const readUnknown = <K extends PropertyKey>(
	target: { readonly [P in K]?: unknown },
	key: K,
): unknown => target[key]

/** Reflect.get for a key the target's type doesn't list. */
export const getUnknown: (target: object, key: PropertyKey, receiver?: unknown) => unknown = Reflect.get

/** typeof "function", as a function of unknown arguments and result rather than Function, whose calls give any. */
export const isFunction = (value: unknown): value is (this: unknown, ...args: unknown[]) => unknown =>
	typeof value === "function"

/** Reflect.apply, its result unknown. */
export const applyUnknown: (
	fn: (...args: never[]) => unknown,
	thisArg: unknown,
	args: ArrayLike<unknown>,
) => unknown = Reflect.apply

/** The value, typed as the wider T it is checked against. For a field's start value in an object literal. */
export const typed = <T>(value: T): T => value
