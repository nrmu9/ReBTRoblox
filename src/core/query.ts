// A leading > means "direct child of this element".

const LEADING_CHILD = /(^|,)\s*(?=>)/g

export const scopeSelector = (selector: string): string => selector.replace(LEADING_CHILD, "$&:scope")

export const find = <T extends Element = Element>(self: ParentNode, selector: string): T | null =>
	self.querySelector<T>(scopeSelector(selector))

export const findAll = <T extends Element = Element>(self: ParentNode, selector: string): NodeListOf<T> =>
	self.querySelectorAll<T>(scopeSelector(selector))

export const query = <T extends Element = Element>(selector: string): T | null => find<T>(document, selector)
export const queryAll = <T extends Element = Element>(selector: string): NodeListOf<T> =>
	findAll<T>(document, selector)
export const queryReq = <T extends Element = HTMLElement>(selector: string): T => req<T>(document, selector)

export const req = <T extends Element = HTMLElement>(self: ParentNode, selector: string): T => {
	const found = find<T>(self, selector)

	if (!found) {
		throw new Error(`No element matches "${selector}"`)
	}

	return found
}
