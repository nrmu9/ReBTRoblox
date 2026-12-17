import { test } from "node:test"
import assert from "node:assert/strict"
import { hijackXHR, type PageRequest } from "@/pageWorld/hooks"
import { fields } from "@/pageWorld/types"

const LIST = "https://friends.roblox.com/v1/users/1/friends/find"

class FakeXHR extends EventTarget {
	static DONE = 4
	readyState = 0
	status = 0
	responseType = ""

	get responseText() {
		return this.readyState === 4 ? '{"from":"roblox"}' : ""
	}

	get response(): unknown {
		return this.responseType === "json" && this.responseText
			? JSON.parse(this.responseText)
			: this.responseText
	}

	open(_method: string, _url: string) {
		this.readyState = 1
	}

	send() {
		this.readyState = 4
		this.status = 200
	}
}

Object.assign(globalThis, { window: globalThis, document: new EventTarget(), XMLHttpRequest: FakeXHR })

const seen: PageRequest[] = []
let edits = true

hijackXHR((request) => {
	seen.push(request)

	if (edits) {
		request.onResponse.push((json) => {
			Object.assign(fields(json) ?? {}, { edited: true })
		})
	}
})

let filtering = true
const hooked = Reflect.get(FakeXHR.prototype, "open")

// Another extension's hook, loaded after this one, that answers the request itself.
FakeXHR.prototype.open = function (this: FakeXHR, method: string, url: string) {
	if (filtering) {
		const get = () => (this.readyState === 4 ? '{"from":"filter"}' : "")
		Object.defineProperties(this, {
			responseText: { configurable: true, get },
			response: { configurable: true, get },
		})
	}

	hooked.call(this, method, url)
}

const ask = (xhr = new FakeXHR()) => {
	seen.length = 0
	xhr.open("GET", LIST)
	xhr.send()
	return xhr
}

test("another extension's answer stays when no hook edits the request", () => {
	filtering = true
	edits = false
	const xhr = ask()

	assert.equal(xhr.responseText, '{"from":"filter"}')
	assert.equal(xhr.response, '{"from":"filter"}')
	assert.equal(seen[0]?.answered, true)
})

test("hooks edit another extension's answer instead of Roblox's", () => {
	filtering = true
	edits = true
	const xhr = ask()

	assert.deepEqual(JSON.parse(xhr.responseText), { from: "filter", edited: true })
	assert.deepEqual(JSON.parse(String(xhr.response)), { from: "filter", edited: true })
})

test("a reused request drops the edits of its last answer", () => {
	filtering = false
	edits = true
	const xhr = ask()

	assert.deepEqual(JSON.parse(xhr.responseText), { from: "roblox", edited: true })
	assert.equal(seen[0]?.answered, false)

	edits = false
	ask(xhr)

	assert.equal(xhr.responseText, '{"from":"roblox"}')
	assert.equal(seen[0]?.answered, false)
})

test("a json request gets the edited object", () => {
	filtering = false
	edits = true
	const xhr = new FakeXHR()
	xhr.responseType = "json"
	ask(xhr)

	assert.deepEqual(xhr.response, { from: "roblox", edited: true })
})
