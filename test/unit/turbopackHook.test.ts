import { test } from "node:test"
import assert from "node:assert/strict"
import { reactHook } from "@/pageWorld/react"
import { onTurbopackExport } from "@/pageWorld/create"

Object.assign(globalThis, {
	window: globalThis,
	document: Object.assign(new EventTarget(), { readyState: "loading" }),
	addEventListener: () => {},
})

const found: string[] = []
reactHook.onReact = () => void found.push("react")
reactHook.onJSX = () => void found.push("jsx")
reactHook.hookTurbopack()

const fakeReact = { createElement() {}, useContext() {}, version: "19.0.0" }
const fakeJSX = { jsx() {}, jsxs() {}, Fragment: Symbol("fragment") }

type Factory = (context: object, module: { exports: unknown }, exports: object) => void
const run = (factory: unknown, context: object = {}) => {
	assert.equal(typeof factory, "function")
	;(factory as Factory)(context, { exports: {} }, {})
}

const factoryFor =
	(exports: unknown): Factory =>
	(_context, module) => {
		module.exports = exports
	}

test("finds React in a flat chunk and JSX in a nested one", () => {
	const runtime: unknown[] = []
	globalThis.TURBOPACK = runtime

	const flat = [null, 1, factoryFor(fakeReact)]
	const nested = [null, [2, factoryFor(fakeJSX)]]
	runtime.push(flat, nested)

	run(flat[2])
	run((nested[1] as unknown[])[1])

	assert.deepEqual(found, ["react", "jsx"])
})

test("listeners get a module's exports until they stop, after React was found", () => {
	const seen: unknown[] = []
	const defined: unknown[] = []
	const context = { s: (list: unknown) => void defined.push(list) }
	const stop = onTurbopackExport((value) => void seen.push(value))

	const button = { render() {} }
	let late: unknown
	const chunk = [
		null,
		3,
		(ctx: typeof context) => {
			ctx.s(["B", 0, button, "late", () => late])
			late = "set after"
		},
	]
	;(globalThis.TURBOPACK as unknown[]).push(chunk)

	run(chunk[2], context)
	assert.deepEqual(seen, [button, "set after"])
	assert.equal(defined.length, 1)

	stop()
	run(chunk[2], { s: context.s })
	assert.equal(seen.length, 2)
})
