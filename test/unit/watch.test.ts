import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"
import {
	elementKeys,
	isLocalHas,
	isNonLocal,
	isScoped,
	outermost,
	type ElementOf,
} from "@/dom/watch/selector"
import { visibleTimeout } from "@/dom/watch/timeout"
import type { watch } from "@/dom/watch"

// Checked by tsc, which fails if an expected error goes away; the calls themselves never run.
const typeChecks = (watchFn: typeof watch) => {
	const image: ElementOf<"img.thumb"> = {} as HTMLImageElement
	const link: ElementOf<"#header ul > li a[href^='/users/']"> = {} as HTMLAnchorElement
	const svg: ElementOf<".icon svg"> = {} as SVGSVGElement
	const loose: ElementOf<".card"> = {} as Element
	const list: ElementOf<"a, img"> = {} as Element

	watchFn("img.thumb", (element) => element.src)
	watchFn("a.text-link[href]", (element) => element.href)
	watchFn("li:not(.btr-x)", (element) => element.value)
	watchFn<HTMLAnchorElement>(".link", (element) => element.href)
	watchFn(".card", (element: HTMLElement) => element.dataset)

	// @ts-expect-error an img is no anchor
	watchFn("img.thumb", (element) => element.href)
	// @ts-expect-error only a tag says which element it is
	watchFn(".card", (element) => element.dataset)
	// @ts-expect-error an img is not a div
	const wrong: ElementOf<"div > img"> = {} as HTMLDivElement

	return [image, link, svg, loose, list, wrong]
}

test("type checks compile", () => assert.equal(typeof typeChecks, "function"))

test("a leading > needs a sweep of the root", () => {
	assert.equal(isScoped(":scope>body"), true)
	assert.equal(isScoped(".a > .b"), false)
})

test("selectors that depend on siblings or descendants are non-local", () => {
	for (const selector of [
		".menu:has(a)",
		".a + .b",
		".a ~ .b",
		"li:nth-child(2)",
		"li:last-child",
		".x:empty",
	]) {
		assert.equal(isNonLocal(selector), true, selector)
	}

	for (const selector of [".a .b", "#x > li.y", '[class~="x"]', 'a[href*="a+b"]', "li:not(.btr-x)"]) {
		assert.equal(isNonLocal(selector), false, selector)
	}
})

test("outermost drops nodes inside others in the list", () => {
	const parents = new Map<string, string | null>([
		["root", null],
		["a", "root"],
		["a1", "a"],
		["a1x", "a1"],
		["b", "root"],
	])
	const parentOf = (node: string) => parents.get(node) ?? null

	assert.deepEqual(outermost(["a1x", "a", "b", "a1", "a"], parentOf), ["a", "b"])
	assert.deepEqual(outermost(["a1x", "b"], parentOf), ["a1x", "b"])
	assert.deepEqual(outermost([], parentOf), [])
})

const fakeDocument = () => {
	const target = new EventTarget() as EventTarget & { visibilityState: string }
	target.visibilityState = "visible"
	;(globalThis as { document?: unknown }).document = target

	return (state: "visible" | "hidden") => {
		target.visibilityState = state
		target.dispatchEvent(new Event("visibilitychange"))
	}
}

// Mock timers don't cover performance.now, so it reads the mocked Date.
const fakeClock = (t: TestContext) => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 })
	const real = Object.getOwnPropertyDescriptor(globalThis, "performance")
	Object.defineProperty(globalThis, "performance", { value: { now: () => Date.now() }, configurable: true })
	t.after(() => real && Object.defineProperty(globalThis, "performance", real))
	return (ms: number) => t.mock.timers.tick(ms)
}

test("a visible timeout doesn't count hidden time", (t) => {
	const tick = fakeClock(t)
	const setVisibility = fakeDocument()
	let fired = 0

	visibleTimeout(60, () => fired++)
	tick(20)
	setVisibility("hidden")
	tick(80)
	assert.equal(fired, 0)

	setVisibility("visible")
	tick(39)
	assert.equal(fired, 0)
	tick(1)
	assert.equal(fired, 1)
})

test("a visible timeout can be cancelled, and Infinity never fires", (t) => {
	const tick = fakeClock(t)
	fakeDocument()
	let fired = 0

	visibleTimeout(10, () => fired++)()
	visibleTimeout(Infinity, () => fired++)
	tick(1000)
	assert.equal(fired, 0)
})

test("a :has() of the element's own descendants is handled locally", () => {
	for (const selector of [
		".menu:has(a)",
		'.foundation-web-menu:has(a[role=menuitem][href*="/my/account"])',
		".list > a[href$='/plus']:has(> .text-truncate-end)",
		".x :has(li:first-child .y)",
		".a:has(b), .c",
	]) {
		assert.equal(isLocalHas(selector), true, selector)
	}

	for (const selector of [
		".a:has(+ .b)",
		".a:has(~ .b)",
		".a:has(b) .c",
		":not(:has(b))",
		"li:first-child:has(a)",
		".a:has(b) + .c",
		".a:has(b), .c + .d",
		".a .b",
		"ul:has(> li:first-child .q):has(> li .r) > li:not(:first-child)",
	]) {
		assert.equal(isLocalHas(selector), false, selector)
	}
})

test("each selector part's element needs an id, class or tag", () => {
	assert.deepEqual(elementKeys(".a .b"), [".b"])
	assert.deepEqual(elementKeys("#x > li.y"), [".y"])
	assert.deepEqual(elementKeys("div#main.card"), ["#main"])
	assert.deepEqual(elementKeys('a[href^="/users/"]'), ["a"])
	assert.deepEqual(elementKeys(".a:not(.b), span"), [".a", "span"])
	assert.deepEqual(elementKeys(".menu:has(a.link)"), [".menu"])
	assert.equal(elementKeys("[data-x]"), null)
	assert.equal(elementKeys(".a, :not(.b)"), null)
	assert.equal(elementKeys("*"), null)
})
