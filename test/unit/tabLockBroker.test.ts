import { test } from "node:test"
import assert from "node:assert/strict"
import { contentScript } from "@/platform/messaging"
import { startTabLocks } from "@/platform/tabLockBroker"

const fakePort = () => {
	const posted: unknown[] = []
	const closed: Array<() => void> = []
	const port = {
		onMessage: { addListener() {}, removeListener() {} },
		onDisconnect: { addListener: (fn: () => void) => closed.push(fn), removeListener() {} },
		postMessage: (message: unknown) => posted.push(message),
	} as unknown as chrome.runtime.Port

	contentScript.onPortAdded(port)

	const close = () => {
		contentScript.onPortRemoved(port)
		closed.forEach((fn) => fn())
	}

	return { port, posted, close }
}

const lock = (port: chrome.runtime.Port, id: number, ifAvailable = false) =>
	contentScript.onPortMessage(port, { name: "tabLock", id, data: { name: "x", ifAvailable } })

const unlock = (port: chrome.runtime.Port) =>
	contentScript.onPortMessage(port, { name: "tabUnlock", data: { name: "x" } })

test("tab locks go to one tab at a time and pass on when released or closed", () => {
	if (!contentScript.handlers.has("tabLock")) {
		startTabLocks()
	}

	const a = fakePort()
	const b = fakePort()
	const c = fakePort()

	try {
		lock(a.port, 1)
		assert.deepEqual(a.posted, [{ id: 1, data: true, final: false }])

		lock(b.port, 1, true)
		assert.deepEqual(b.posted, [{ id: 1, data: false, final: true }])

		lock(b.port, 2)
		lock(c.port, 1)
		assert.equal(b.posted.length, 1)

		unlock(a.port)
		assert.deepEqual(a.posted.at(-1), { id: 1, data: false, final: true })
		assert.deepEqual(b.posted.at(-1), { id: 2, data: true, final: false })
		assert.deepEqual(c.posted, [])

		b.close()
		assert.deepEqual(c.posted, [{ id: 1, data: true, final: false }])

		unlock(c.port)
		lock(a.port, 2, true)
		assert.deepEqual(a.posted.at(-1), { id: 2, data: true, final: false })
		unlock(a.port)
	} finally {
		a.close()
		c.close()
	}
})
