import type { ElementOf } from "@/dom/watch/selector"

// A leading > means "direct child of this element".

const LEADING_CHILD = /(^|,)\s*(?=>)/g

export const scopeSelector = (selector: string): string => selector.replace(LEADING_CHILD, "$&:scope")

/** Like querySelector's typing, but a selector without a tag gives an HTMLElement, not an Element. */
export type Found<S extends string> = ElementOf<S, HTMLElement>

/** The first match under root, or null. A leading > in the selector means root's direct children. */
export function find<S extends string>(root: ParentNode, selector: S): Found<S> | null
export function find<E extends Element>(root: ParentNode, selector: string): E | null
export function find(root: ParentNode, selector: string): Element | null {
	return root.querySelector(scopeSelector(selector))
}

/** Like find, but throws when nothing matches. */
export function req<S extends string>(root: ParentNode, selector: S): Found<S>
export function req<E extends Element>(root: ParentNode, selector: string): E
export function req(root: ParentNode, selector: string): Element {
	const found = root.querySelector(scopeSelector(selector))

	if (!found) {
		throw new Error(`No element matches "${selector}"`)
	}

	return found
}

/** Every match under root, as an array, since Firefox content scripts can't always iterate a NodeList. */
export function findAll<S extends string>(root: ParentNode, selector: S): Found<S>[]
export function findAll<E extends Element>(root: ParentNode, selector: string): E[]
export function findAll(root: ParentNode, selector: string): Element[] {
	return toArray(root.querySelectorAll(scopeSelector(selector)))
}

/** A DOM list (children, classList, a NodeList) as an array, read by index rather than its iterator. */
export const toArray = <T>(list: { readonly length: number; item(index: number): T | null }): T[] => {
	const result: T[] = []

	for (let index = 0; index < list.length; index++) {
		const item = list.item(index)

		if (item !== null) {
			result.push(item)
		}
	}

	return result
}
