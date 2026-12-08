import type { ElementOf } from "@/dom/watch/selector"

// A leading > means "direct child of this element".

const LEADING_CHILD = /(^|,)\s*(?=>)/g

export const scopeSelector = (selector: string): string => selector.replace(LEADING_CHILD, "$&:scope")

/** A selector without a tag types as HTMLElement instead of Element. */
export type Found<S extends string> = ElementOf<S, HTMLElement>

/** A leading > in the selector matches root's direct children. */
export function find<S extends string>(root: ParentNode, selector: S): Found<S> | null
export function find<E extends Element>(root: ParentNode, selector: string): E | null
export function find(root: ParentNode, selector: string): Element | null {
	return root.querySelector(scopeSelector(selector))
}

export function req<S extends string>(root: ParentNode, selector: S): Found<S>
export function req<E extends Element>(root: ParentNode, selector: string): E
export function req(root: ParentNode, selector: string): Element {
	const found = root.querySelector(scopeSelector(selector))

	if (!found) {
		throw new Error(`No element matches "${selector}"`)
	}

	return found
}

/** Returns an array because Firefox content scripts can't always iterate a NodeList. */
export function findAll<S extends string>(root: ParentNode, selector: S): Found<S>[]
export function findAll<E extends Element>(root: ParentNode, selector: string): E[]
export function findAll(root: ParentNode, selector: string): Element[] {
	return toArray(root.querySelectorAll(scopeSelector(selector)))
}

/** Reads a DOM list by index rather than through its iterator. */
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
