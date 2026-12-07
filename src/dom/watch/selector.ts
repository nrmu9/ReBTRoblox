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

interface Part {
	text: string
	/** Each :has( at depth 0: where it starts in text, and its argument. */
	has: { at: number; arg: string }[]
	/** A :has( inside another pseudo-class, such as :not(:has(a)). */
	nested: boolean
	/** Index in text of the last combinator at depth 0. */
	lastCombinator: number
}

/** The comma-separated parts of a selector, read at depth 0. */
const partsOf = (selector: string): Part[] => {
	const newPart = (): Part => ({ text: "", has: [], nested: false, lastCombinator: -1 })
	const parts = [newPart()]
	let part = parts[0] as Part
	let depth = 0
	let hasAt = -1

	for (const char of selector) {
		if (char === "," && depth === 0) {
			part = newPart()
			parts.push(part)
			continue
		}

		if (char === "(") {
			if (part.text.endsWith(":has")) {
				if (depth === 0) {
					hasAt = part.text.length - 4
				} else {
					part.nested = true
				}
			}
			depth++
		} else if (char === ")") {
			depth--
			if (depth === 0 && hasAt !== -1) {
				part.has.push({ at: hasAt, arg: part.text.slice(hasAt + 5) })
				hasAt = -1
			}
		} else if (depth === 0 && /[\s>+~]/.test(char) && part.text.trim()) {
			part.lastCombinator = part.text.length
		}

		part.text += char
	}

	return parts
}

/** True for `.menu:has(a)`: a :has() of descendants on the element itself, so only additions inside it count. */
export const isLocalHas = (selector: string): boolean => {
	const parts = partsOf(selector.replace(QUOTED, "x").trim())

	return (
		parts.some((part) => part.has.length > 0) &&
		parts.every((part) => {
			let rest = part.text

			for (const { arg } of part.has) {
				rest = rest.replace(`:has(${arg})`, "")
			}

			return (
				!part.nested &&
				!NONLOCAL.test(rest) &&
				part.has.every(({ at, arg }) => at > part.lastCombinator && !/^\s*[+~]/.test(arg))
			)
		})
	)
}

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

const KEY = /^(?:#([\w-]+)|\.([\w-]+)|([a-z][\w-]*))/i

/** The id, class or tag each part's matched element must have, as #id, .class or tag; null if a part has none. */
export const elementKeys = (selector: string): string[] | null => {
	if (selector.includes("\\")) {
		return null
	}

	const keys: string[] = []

	for (const part of partsOf(selector.replace(QUOTED, "").trim())) {
		const compound = part.text.slice(part.lastCombinator + 1).trim()
		let key: string | null = null

		// The first id or class at depth 0, else the tag.
		for (let index = 0, depth = 0; index < compound.length && !key; index++) {
			const char = compound[index] as string
			depth += char === "(" ? 1 : char === ")" ? -1 : 0

			if (depth === 0 && (char === "#" || char === ".")) {
				const match = KEY.exec(compound.slice(index))
				key = match ? char + (match[1] ?? match[2]) : null
			}
		}

		key ??= KEY.exec(compound)?.[3]?.toLowerCase() ?? null

		if (!key) {
			return null
		}

		keys.push(key)
	}

	return keys
}
