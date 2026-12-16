import { findAll } from "@/dom/query"
import { mustWait, whenHydrated } from "@/dom/hydration"

/** Until React has hydrated, css/early.css draws this name over the label. */
export const NAME_ATTRIBUTE = "data-btr-name"

// Counts and "New" badges are separate elements. Only whole ones are left out, so names keep their digits.
const BADGE_TEXT = /^(\d[\d,.]*[KMB+]?|New)$/

/** Labels with a name of the user's, and what Roblox had there. */
const renamed = new WeakMap<Text, { original: string; name: string }>()

const isRenamed = (node: Text) => renamed.get(node)?.name === node.data

const textNodes = (item: Element): Text[] => {
	const nodes: Text[] = []
	const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT)

	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (node instanceof Text) {
			nodes.push(node)
		}
	}

	return nodes
}

/** The texts of an item, without its counts and badges. */
export const labelNodes = (item: Element): Text[] =>
	textNodes(item).filter((node) => {
		const text = node.data.trim()
		return !!text && (isRenamed(node) || !BADGE_TEXT.test(text))
	})

/** As Roblox wrote it. */
export const originalText = (node: Text): string =>
	(isRenamed(node) ? renamed.get(node)?.original : null) ?? node.data

/** An item's textContent before any renaming. Items without a link are told apart by it. */
export const originalTextContent = (item: Element): string => textNodes(item).map(originalText).join("")

/** The username card and the Plus banner hold several texts and have no one label to rename. */
export const onlyLabel = (item: Element): Text | null => {
	const nodes = labelNodes(item)
	return nodes.length === 1 ? (nodes[0] ?? null) : null
}

const clearDrawn = (item: Element) => {
	for (const element of findAll(item, `[${NAME_ATTRIBUTE}]`)) {
		element.removeAttribute(NAME_ATTRIBUTE)
	}
}

/** Shows Roblox's own label when there is no name. React keeps the text node, so only its data changes. */
export const setItemName = (item: Element, name: string | null, again: () => void): void => {
	const label = onlyLabel(item)

	if (!label) {
		return
	}

	const element = label.parentElement

	if (name && element && mustWait(element)) {
		if (element.getAttribute(NAME_ATTRIBUTE) !== name) {
			element.setAttribute(NAME_ATTRIBUTE, name)
			whenHydrated(again)
		}
		return
	}

	clearDrawn(item)
	const original = originalText(label)

	if (name) {
		renamed.set(label, { original, name })
	} else {
		renamed.delete(label)
	}

	if (label.data !== (name ?? original)) {
		label.data = name ?? original
	}
}
