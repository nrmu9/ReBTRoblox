import { test } from "node:test"
import assert from "node:assert/strict"
import { createLayerStack, trapTarget } from "@/ui/layerStack"
import type { ButtonOptions } from "@/ui/button"
import type { DialogOptions } from "@/ui/dialog"
import type { Icon } from "@/ui/types"

test("Only the newest layer is on top, and layers can leave in any order", () => {
	const stack = createLayerStack<string>()
	const removeA = stack.push("a")
	const removeB = stack.push("b")
	stack.push("c")

	assert.equal(stack.top(), "c")
	removeB()
	assert.equal(stack.top(), "c")
	assert.equal(stack.size, 2)

	removeA()
	removeA()
	assert.equal(stack.size, 1)
	assert.equal(stack.top(), "c")
})

test("The same layer pushed twice is two layers", () => {
	const stack = createLayerStack<string>()
	const first = stack.push("x")
	stack.push("x")

	first()
	assert.equal(stack.size, 1)
	assert.equal(stack.top(), "x")
})

test("An empty stack has no top", () => {
	const stack = createLayerStack<() => void>()
	assert.equal(stack.top(), undefined)
	stack.push(() => {})()
	assert.equal(stack.top(), undefined)
})

test("Tab wraps at the ends of a trap and leaves the middle to the browser", () => {
	assert.equal(trapTarget(3, 2, false), 0)
	assert.equal(trapTarget(3, 0, true), 2)
	assert.equal(trapTarget(3, 0, false), null)
	assert.equal(trapTarget(3, 1, true), null)
})

test("Tab enters a trap at its first stop, Shift+Tab at its last", () => {
	assert.equal(trapTarget(3, -1, false), 0)
	assert.equal(trapTarget(3, -1, true), 2)
})

test("A trap with no stops keeps the focus on itself", () => {
	assert.equal(trapTarget(0, -1, false), -1)
	assert.equal(trapTarget(0, -1, true), -1)
})

test("A single stop keeps the focus", () => {
	assert.equal(trapTarget(1, 0, false), 0)
	assert.equal(trapTarget(1, 0, true), 0)
})

test("Variants, sizes and icons are checked by the compiler", () => {
	const ok: ButtonOptions = { label: "Save", variant: "emphasis", size: "small", icon: "regular-x" }
	const dialogOk: Pick<DialogOptions, "title" | "size" | "gap"> = {
		title: "Hi",
		size: "large",
		gap: "small",
	}
	assert.ok(ok && dialogOk)

	// @ts-expect-error a variant Roblox doesn't have
	const badVariant: ButtonOptions = { label: "Save", variant: "primary" }
	// @ts-expect-error a size Roblox doesn't have
	const badSize: Pick<DialogOptions, "size"> = { size: "huge" }
	// @ts-expect-error an icon name with a typo
	const badIcon: Icon = "regular-magnifyingglass"
	// @ts-expect-error a class that isn't ours
	const badClass: ButtonOptions = { label: "Save", className: "foundation-web-button" }
	assert.ok(badVariant && badSize && badIcon && badClass)
})
