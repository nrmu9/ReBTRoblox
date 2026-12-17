import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"

import { holdBack, isHeldBack, untilIdle, yieldToMain } from "@/engine/pace"

const idleCallbacks = (t: TestContext) => {
	const queued = new Map<number, () => void>()
	let last = 0

	Object.assign(globalThis, {
		requestIdleCallback: (fn: () => void) => {
			queued.set(++last, fn)
			return last
		},
		cancelIdleCallback: (id: number) => void queued.delete(id),
	})
	t.after(() => {
		Reflect.deleteProperty(globalThis, "requestIdleCallback")
		Reflect.deleteProperty(globalThis, "cancelIdleCallback")
	})

	return {
		queued,
		idle: () => {
			for (const fn of queued.values()) {
				fn()
			}
		},
	}
}

test("Work runs at once unless held back", async (t) => {
	const { queued } = idleCallbacks(t)
	await untilIdle()
	await yieldToMain()
	assert.equal(queued.size, 0)
})

test("Held back work waits for an idle moment", async (t) => {
	const { queued, idle } = idleCallbacks(t)
	const release = holdBack()
	let ran = 0

	const work = Promise.all([untilIdle().then(() => ran++), yieldToMain().then(() => ran++)])
	await Promise.resolve()
	assert.deepEqual([ran, queued.size], [0, 2])

	idle()
	await work
	assert.equal(ran, 2)
	release()
})

test("The last release lets waiting work go on", async (t) => {
	const { queued } = idleCallbacks(t)
	const first = holdBack()
	const second = holdBack()
	const work = untilIdle()

	first()
	first()
	assert.ok(isHeldBack())
	assert.equal(queued.size, 1)

	second()
	await work
	assert.ok(!isHeldBack())
	assert.equal(queued.size, 0)
})
