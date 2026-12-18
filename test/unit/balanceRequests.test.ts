import { test } from "node:test"
import assert from "node:assert/strict"
import { getUnknown } from "@/util/unknown"

const URL = "https://economy.roblox.com/v1/users/1/currency"

class FakeXHR extends EventTarget {
	static readonly DONE = 4
	static sent: FakeXHR[] = []
	url = ""
	status = 0
	statusText = ""
	responseType = ""
	readyState = 0
	body = ""

	open(_method: string, url: string) {
		this.url = url
		this.readyState = 1
	}
	get responseText() {
		return this.body
	}
	send() {
		FakeXHR.sent.push(this)
	}
	getAllResponseHeaders() {
		return "content-type: application/json\r\n"
	}
	answer(status: number, body: string) {
		Object.assign(this, { status, body, readyState: 4 })
		this.dispatchEvent(new Event("readystatechange"))
		this.dispatchEvent(new Event("loadend"))
	}
}

Object.assign(globalThis, {
	window: globalThis,
	XMLHttpRequest: FakeXHR,
	ProgressEvent: Event,
	fetch: async () => new Response("{}"),
})

const page = new EventTarget()
globalThis.addEventListener = page.addEventListener.bind(page) as typeof addEventListener

const { balanceRequestsFunctions } = await import("@/pageWorld/balanceRequests")
const { hijackXHR } = await import("@/pageWorld/hooks")

// The shared hook goes in once, so a fresh page keeps it.
const read: string[] = []
hijackXHR((request) => void request.onRead.push((json) => read.push(JSON.stringify(json))))
const prototype = { open: FakeXHR.prototype.open, send: FakeXHR.prototype.send }

/** Hooks a fresh page. */
const start = () => {
	Object.assign(FakeXHR.prototype, prototype)
	FakeXHR.sent = []
	read.length = 0
	balanceRequestsFunctions.shareBalance()
}

const ask = (url = URL, method = "GET", xhr = new FakeXHR()) => {
	const got: string[] = []
	xhr.addEventListener("loadend", () => got.push(`${xhr.status} ${xhr.responseText}`))
	xhr.addEventListener("readystatechange", () => got.push(`state ${xhr.readyState}`))
	xhr.open(method, url)
	xhr.send()
	return got
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const body = '{"robux":5}'

test("requests during and after the first one get its answer", async () => {
	start()
	const asked = [ask(), ask()]
	FakeXHR.sent[0]?.answer(200, body)
	await settle()
	asked.push(ask())
	await settle()

	assert.equal(FakeXHR.sent.length, 1)
	const each = ["state 4", `200 ${body}`]
	// Older axios acts on readystatechange, newer on loadend.
	assert.deepEqual(asked, [each, each, each])
	// Our own hooks would take a shared answer for a newer balance.
	assert.deepEqual(read, [body])
})

test("a refused first request leaves the others to ask for themselves", async () => {
	start()
	ask()
	const second = ask()
	FakeXHR.sent[0]?.answer(429, "{}")
	await settle()
	assert.equal(FakeXHR.sent.length, 2)
	FakeXHR.sent[1]?.answer(200, body)
	assert.deepEqual(second, ["state 4", `200 ${body}`])
})

test("a first request that hangs doesn't hold the others up for long", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] })
	start()
	ask()
	const second = ask()
	t.mock.timers.tick(2900)
	await Promise.resolve()
	assert.equal(FakeXHR.sent.length, 1)
	t.mock.timers.tick(200)
	await Promise.resolve()
	assert.equal(FakeXHR.sent.length, 2)
	FakeXHR.sent[1]?.answer(200, body)
	assert.deepEqual(second, ["state 4", `200 ${body}`])
})

test("a request another extension answers is left to it", async () => {
	start()
	ask()
	FakeXHR.sent[0]?.answer(200, body)
	const theirs = new FakeXHR()
	Object.defineProperty(theirs, "responseText", { value: '{"robux":9}' })
	const got = ask(URL, "GET", theirs)
	await settle()
	assert.equal(FakeXHR.sent.length, 2)
	theirs.answer(200, body)
	assert.deepEqual(got, ["state 4", '200 {"robux":9}'])
})

test("a purchase or a changed balance ends the sharing", async () => {
	for (const change of [
		() => void ask("https://economy.roblox.com/v1/purchases/products/7", "POST"),
		() => void ask("https://apis.roblox.com/cloud/v2/avatar-marketplace-orders", "POST"),
		() => void page.dispatchEvent(new Event("navigation-update-user-currency")),
	]) {
		start()
		ask()
		FakeXHR.sent[0]?.answer(200, body)
		change()
		const before = FakeXHR.sent.length
		ask()
		await settle()
		assert.equal(FakeXHR.sent.length, before + 1)
	}
})

test("an old answer and other addresses aren't shared", async () => {
	start()
	ask()
	FakeXHR.sent[0]?.answer(200, body)
	ask(`${URL}/other`)
	assert.equal(FakeXHR.sent.length, 2)

	const now = Date.now
	Date.now = () => now() + 11_000
	ask()
	Date.now = now
	assert.equal(FakeXHR.sent.length, 3)
	assert.equal(getUnknown(FakeXHR.sent[2] ?? {}, "url"), URL)
})
