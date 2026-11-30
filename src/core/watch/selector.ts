// Pure selector helpers, so they run in Node tests.

type Cut<S extends string, D extends string> = S extends `${infer Head}${D}${string}` ? Head : S
type Trim<S extends string> = S extends ` ${infer R}` ? Trim<R> : S extends `${infer R} ` ? Trim<R> : S

/** The last compound selector, the one the matched element itself must satisfy. */
type LastCompound<S extends string> = S extends `${string} ${infer R}`
	? LastCompound<R>
	: S extends `${string}>${infer R}`
		? LastCompound<R>
		: S extends `${string}+${infer R}`
			? LastCompound<R>
			: S extends `${string}~${infer R}`
				? LastCompound<R>
				: S

type TagOf<S extends string> = Lowercase<Cut<Cut<Cut<Cut<Trim<LastCompound<Trim<S>>>, ".">, "#">, "[">, ":">>

type TagMap = HTMLElementTagNameMap & Omit<SVGElementTagNameMap, keyof HTMLElementTagNameMap>

/** What querySelector would type the element as: "img.x" is an HTMLImageElement, ".x" an Element (or Loose). */
export type ElementOf<S extends string, Loose extends Element = Element> = string extends S
	? Loose
	: S extends `${string},${string}`
		? Loose
		: TagOf<S> extends keyof TagMap
			? TagMap[TagOf<S>]
			: Loose

/** A leading > means "direct child of the root", which only a sweep of the root can see. */
export const isScoped = (selector: string): boolean => selector.includes(":scope")

const QUOTED = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\[[^\]]*\]/g
const NONLOCAL = /:has\(|[+~]|:(?:nth-|first-|last-|only-|empty)/

/** True when inserting or removing a node can change whether an element outside it matches. */
export const isNonLocal = (selector: string): boolean => NONLOCAL.test(selector.replace(QUOTED, ""))

/** Drops nodes inside another node of the list, since sweeping the outer one covers them. */
export const outermost = <N>(nodes: Iterable<N>, parentOf: (node: N) => N | null): N[] => {
	const all = new Set(nodes)
	const result: N[] = []

	for (const node of all) {
		let inside = false

		for (let parent = parentOf(node); parent; parent = parentOf(parent)) {
			if (all.has(parent)) {
				inside = true
				break
			}
		}

		if (!inside) {
			result.push(node)
		}
	}

	return result
}
