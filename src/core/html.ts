import { assert } from "@/core/util"

/** A break inside text becomes a space, as in HTML; one beside a tag is just indentation. */
export const markupWithMarkers = (parts: readonly string[]) => {
	let result = parts[0] ?? ""

	for (let i = 1; i < parts.length; i++) {
		result += `!btr${i - 1}!` + parts[i]
	}

	return result.replace(/([^\s>])\n\s*(?=[^\s<])/g, "$1 ").replace(/\n[^\S ]*/g, "")
}

const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "xlink:href", "poster"])

/** Browsers ignore control characters, spaces and case in a scheme, so this does too. */
export const isUnsafeUrl = (value: string): boolean => {
	// oxlint-disable-next-line no-control-regex
	const url = value.replace(/[\u0000-\u0020]/g, "").toLowerCase()
	return (
		url.startsWith("javascript:") ||
		url.startsWith("vbscript:") ||
		(url.startsWith("data:") && !url.startsWith("data:image/"))
	)
}

/** Values never reach the parser. DOMParser, as stores flag markup assigned to elements. */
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

				// A value can't add markup, but an address made from one could still run script.
				node.nodeValue = URL_ATTRIBUTES.has(name) && isUnsafeUrl(filled) ? "#" : filled
			}
		} else if (node.nodeType === Node.TEXT_NODE) {
			node.nodeValue = node.nodeValue?.replace(replaceRegex, replaceFn) ?? null
		}
	}

	replaceInserts(template.content)

	return template
}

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
