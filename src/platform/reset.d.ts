// As ts-reset does: library APIs that hand back unchecked values return unknown, so they are read before use.
// Merged interface members are tried before the library's own overloads.

interface JSON {
	parse(text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown): unknown
}

interface Body {
	json(): Promise<unknown>
}

interface ArrayConstructor {
	isArray(arg: unknown): arg is unknown[]
	(arrayLength: number): unknown[]
	new (arrayLength: number): unknown[]
}

interface Promise<T> {
	then<TResult1 = T, TResult2 = never>(
		onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | undefined | null,
		onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | undefined | null,
	): Promise<TResult1 | TResult2>
	catch<TResult = never>(
		onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | undefined | null,
	): Promise<T | TResult>
}

interface ObjectConstructor {
	entries<T>(o: { [s: string]: T } | ArrayLike<T>): [string, T][]
	entries(o: {}): [string, unknown][]
	values<T>(o: { [s: string]: T } | ArrayLike<T>): T[]
	values(o: {}): unknown[]
	fromEntries<T>(entries: Iterable<readonly [PropertyKey, T]>): { [k: string]: T }
	fromEntries(entries: Iterable<readonly unknown[]>): { [k: string]: unknown }
	getPrototypeOf(o: unknown): object | null
	setPrototypeOf<T>(o: T, proto: object | null): T
	getOwnPropertyDescriptor(o: unknown, p: PropertyKey): TypedPropertyDescriptor<unknown> | undefined
}
