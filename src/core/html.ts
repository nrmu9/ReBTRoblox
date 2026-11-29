import { assert } from "@/core/util"

/**
 * Builds a detached <template> from a tagged literal.
 *
 * Interpolated values never reach the html parser. Each one is replaced by a
 * `!btrN!` marker first, the markup is parsed with only those markers in it,
 * and the values are substituted afterwards by walking the parsed tree and
 * writing them into text nodes and attribute values, where they stay data. So
 * a value cannot introduce an element or an attribute however it is written,
 * and the parser below only ever sees literals from this codebase.
 *
 * It parses with DOMParser rather than by assigning markup to an element, which
 * store reviews flag whatever the string is. Wrapped in a template, the markup
 * goes through the same template parsing rules, so table rows and SVG come out
 * as they would in one.
 */
/**
 * Joins the literal pieces with a `!btrN!` marker for each value. A line break
 * inside text reads as a space, as in HTML, whatever the characters around it:
 * requiring letters on both sides glued "them.Those" together. Breaks next to a
 * tag still go, as they are only indentation. Trimmed with the markers in
 * place, so a break between text and a value ("Unlocked", then the date on the
 * next line) stays a space too.
 */
export const markupWithMarkers = (parts: readonly string[]) => {
	let result = parts[0] ?? ""

	for (let i = 1; i < parts.length; i++) {
		result += `!btr${i - 1}!` + parts[i]
	}

	return result.replace(/([^\s>])\n\s*(?=[^\s<])/g, "$1 ").replace(/\n[^\S ]*/g, "")
}

// Attributes whose value the browser follows as an address.
const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "xlink:href", "poster"])

/**
 * Whether an address would run script rather than go somewhere: javascript:,
 * vbscript:, or data: other than an image. Browsers ignore spaces, tabs and
 * case in the scheme, so this does too.
 */
export const isUnsafeUrl = (value: string): boolean => {
	// oxlint-disable-next-line no-control-regex
	const url = value.replace(/[\u0000-\u0020]/g, "").toLowerCase()
	return (
		url.startsWith("javascript:") ||
		url.startsWith("vbscript:") ||
		(url.startsWith("data:") && !url.startsWith("data:image/"))
	)
}

export const htmltemplate = function (
	pieces: TemplateStringsArray | string,
	...args: unknown[]
): HTMLTemplateElement {
	const parts: readonly string[] = typeof pieces === "string" ? [pieces] : pieces
	const result = markupWithMarkers(parts)

	// A template in a document of its own ends up in that document's head.
	const template = new DOMParser()
		.parseFromString(`<template>${result}</template>`, "text/html")
		.querySelector("template")

	assert(template, "template markup did not parse")

	const replaceRegex = new RegExp(`!btr(\\d+)!`, "g")
	const replaceFn = (_: string, i: string) => String(args[parseInt(i, 10)])

	const replaceInserts = (node: Node) => {
		if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
			if (node instanceof Element) {
				for (const attr of node.attributes) {
					replaceInserts(attr)
				}
			}

			for (const child of node.childNodes) {
				replaceInserts(child)
			}
		} else if (node.nodeType === Node.ATTRIBUTE_NODE) {
			const name = node.nodeName.toLowerCase()
			const value = node.nodeValue ?? ""

			if (!name.startsWith("on") && value.includes("!btr")) {
				const filled = value.replace(replaceRegex, replaceFn)

				// A value can't add markup, but an address made from one could still
				// run script, so one that would goes nowhere instead.
				node.nodeValue = URL_ATTRIBUTES.has(name) && isUnsafeUrl(filled) ? "#" : filled
			}
		} else if (node.nodeType === Node.TEXT_NODE) {
			node.nodeValue = node.nodeValue?.replace(replaceRegex, replaceFn) ?? null
		}
	}

	replaceInserts(template.content)

	return template
}

/**
 * Builds a node from markup. Every call site in this codebase produces an
 * element, so an empty template is a programming error rather than a value
 * every caller has to guard.
 */
export const html = function <T extends Element = HTMLElement>(
	pieces: TemplateStringsArray | string,
	...args: unknown[]
): T {
	const template = htmltemplate(pieces, ...args)
	const elem = template.content.firstElementChild ?? template.content.firstChild

	assert(elem, "html template produced no node")
	elem.remove()

	return elem as unknown as T
}
