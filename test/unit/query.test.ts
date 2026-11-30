import { test } from "node:test"
import assert from "node:assert/strict"
import { find, findAll, req, scopeSelector } from "@/core/query"
import { on } from "@/core/events"
import { dateFormat } from "@/core/date"

// Checked by tsc, which fails if an expected error goes away; the calls themselves never run.
const typeChecks = (root: HTMLElement) => {
	const image: HTMLImageElement | null = find(root, "img.thumb")
	const input: HTMLInputElement = req(root, ".row > input[type=checkbox]")
	const links: HTMLAnchorElement[] = findAll(root, "a.text-link")
	const loose: HTMLElement = req(root, ".card")
	const named: HTMLSelectElement = req<HTMLSelectElement>(root, ".picker")

	on(root, "click", (event) => event.clientX)
	on(root, "keydown", (event) => event.key)
	on(document, "visibilitychange", () => {})
	on(window, "resize", (event) => event.currentTarget.innerWidth)
	on(root, "click", "a.more", (event) => event.currentTarget.href)
	on(root, "input", ".field", (event) => event.currentTarget.dataset)

	// @ts-expect-error a typo in the event name
	on(root, "clik", () => {})
	// @ts-expect-error a click has no key
	on(root, "click", (event) => event.key)
	// @ts-expect-error an img is no anchor
	const wrong: HTMLAnchorElement = req(root, "img.thumb")
	// @ts-expect-error the matched element is an img, which has no href
	on(root, "click", "img.icon", (event) => event.currentTarget.href)

	return [image, input, links, loose, named, wrong]
}

test("type checks compile", () => assert.equal(typeof typeChecks, "function"))

test("a leading > scopes each branch to the root's children", () => {
	assert.equal(scopeSelector(">li"), ":scope>li")
	assert.equal(scopeSelector(">li, > span"), ":scope>li, :scope> span")
	assert.equal(scopeSelector("ul > li"), "ul > li")
})

test("dateFormat renders tokens and quoted text", () => {
	const date = new Date(2020, 0, 2, 15, 4, 5)
	assert.equal(dateFormat(date, "YYYY-MM-DD HH:mm:ss"), "2020-01-02 15:04:05")
	assert.equal(dateFormat(date, "MMM D, h:mm A"), "Jan 2, 3:04 PM")
	assert.equal(dateFormat(date, "'at' DDDD"), "at Thursday")
})
