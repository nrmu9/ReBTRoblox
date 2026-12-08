import { toArray } from "@/dom/query"
import { assert, must } from "@/util"

/** cloneNode typed as what it copies. */
export const cloneOf = <T extends Node>(node: T): T => node.cloneNode(true) as T

/** A line break inside text becomes a space as in HTML. One beside a tag is indentation and is dropped. */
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
	const url = value.replace(/[\u0000- ]/g, "").toLowerCase()
	return (
		url.startsWith("javascript:") ||
		url.startsWith("vbscript:") ||
		(url.startsWith("data:") && !url.startsWith("data:image/"))
	)
}

/** `path` is child indexes from the template's content. `attribute` is set when the markers sit in one. */
interface Slot {
	path: number[]
	attribute: string | null
}

interface Parsed {
	template: HTMLTemplateElement
	slots: Slot[]
}

const MARKER = /!btr(\d+)!/g

// TemplateStringsArray objects are one per call site, so each template's markup is parsed once.
const parsedTemplates = new WeakMap<TemplateStringsArray, Parsed>()

const findSlots = (node: Node, path: number[], slots: Slot[]): void => {
	if (node.nodeType === Node.TEXT_NODE) {
		if (node.nodeValue?.includes("!btr")) {
			slots.push({ path, attribute: null })
		}
		return
	}

	if (node instanceof Element) {
		for (const attr of toArray(node.attributes)) {
			if (!attr.name.toLowerCase().startsWith("on") && attr.value.includes("!btr")) {
				slots.push({ path, attribute: attr.name })
			}
		}
	}

	toArray(node.childNodes).forEach((child, index) => findSlots(child, [...path, index], slots))
}

/** Values never reach the parser. DOMParser is used because stores flag markup assigned to elements. */
const parse = (parts: readonly string[]): Parsed => {
	// A template in a document of its own ends up in that document's head.
	const template = new DOMParser()
		.parseFromString(`<template>${markupWithMarkers(parts)}</template>`, "text/html")
		.querySelector("template")

	assert(template, "template markup did not parse")

	const slots: Slot[] = []
	findSlots(template.content, [], slots)

	return { template, slots }
}

const parsedFor = (pieces: TemplateStringsArray | string): Parsed => {
	if (typeof pieces === "string") {
		return parse([pieces])
	}

	let parsed = parsedTemplates.get(pieces)

	if (!parsed) {
		parsed = parse(pieces)
		parsedTemplates.set(pieces, parsed)
	}

	return parsed
}

export const htmltemplate = function (
	pieces: TemplateStringsArray | string,
	...args: unknown[]
): HTMLTemplateElement {
	const { template, slots } = parsedFor(pieces)
	const copy = cloneOf(template)
	const fill = (value: string) => value.replace(MARKER, (_, i: string) => String(args[parseInt(i, 10)]))

	for (const { path, attribute } of slots) {
		let node: Node = copy.content

		for (const index of path) {
			node = must(node.childNodes[index], "template slot")
		}

		if (attribute === null) {
			node.nodeValue = fill(node.nodeValue ?? "")
			continue
		}

		assert(node instanceof Element, "template attribute slot is not an element")
		const filled = fill(node.getAttribute(attribute) ?? "")

		// A value can't add markup, but an address made from one could still run script.
		node.setAttribute(
			attribute,
			URL_ATTRIBUTES.has(attribute.toLowerCase()) && isUnsafeUrl(filled) ? "#" : filled,
		)
	}

	return copy
}

export const html = function <T extends Element = HTMLElement>(
	pieces: TemplateStringsArray | string,
	...args: unknown[]
): T {
	const template = htmltemplate(pieces, ...args)
	const elem = template.content.firstElementChild ?? template.content.firstChild

	assert(elem, "html template produced no node")
	elem.remove()

	return elem as T
}
