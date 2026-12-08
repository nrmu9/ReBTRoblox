// Function tables are merged by name, so a name in two tables would silently keep only one.

/** Every table's functions together. */
export type Merged<T> = T extends readonly [infer First, ...infer Rest] ? First & Merged<Rest> : unknown

/** Names that more than one table has. */
export type SharedNames<T, Seen extends PropertyKey = never> = T extends readonly [infer First, ...infer Rest]
	? (keyof First & Seen) | SharedNames<Rest, Seen | keyof First>
	: never

/** Merged tables. Pass `true` as Check: it fails to compile when two tables share a name, and names it. */
export type Disjoint<
	T extends readonly object[],
	Check extends ([SharedNames<T>] extends [never] ? true : SharedNames<T>),
> = Check extends unknown ? Merged<T> : never

/** One table from several. Fails to compile when two share a name. */
export const mergeTables = <const T extends readonly object[]>(
	...tables: T & ([SharedNames<T>] extends [never] ? unknown : { sharedName: SharedNames<T> })
): Merged<T> => {
	const merged = {}

	for (const table of tables) {
		Object.assign(merged, table)
	}

	return merged as Merged<T>
}
