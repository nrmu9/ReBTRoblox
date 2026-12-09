import { test } from "node:test"
import assert from "node:assert/strict"
import { angularHook } from "@/pageWorld/angular"
import { hookedFetch, type PageRequest } from "@/pageWorld/hooks"
import { reactHook } from "@/pageWorld/react"
import { logCaught, own, setOwner, ShapeError } from "@/pageWorld/shape"
import { getUnknown } from "@/util/unknown"

// A name goes to the error log once per page load, so each test uses its own.

Object.assign(globalThis, { window: globalThis, document: new EventTarget() })

const crashes: unknown[][] = []
const shapes: unknown[][] = []
const logged: unknown[][] = []

const collect = (list: unknown[][]) => (ev: Event) => {
	const detail = getUnknown(ev, "detail")
	if (Array.isArray(detail)) {
		list.push(detail)
	}
}

document.addEventListener("btroblox/content/injectError", collect(crashes))
document.addEventListener("btroblox/content/shapeChanged", collect(shapes))
console.error = (...args: unknown[]) => void logged.push(args)

const fresh = () => {
	crashes.length = 0
	shapes.length = 0
	logged.length = 0
}

/** Registers under name, as inject.js does while it runs an injected function. */
const asOwner = <T>(name: string, register: () => T): T => {
	setOwner(name)
	try {
		return register()
	} finally {
		setOwner("")
	}
}

const URL = "https://friends.roblox.com/v1/users/1/friends"
const answer = async () => new Response(JSON.stringify({ data: [] }))

const crashNames = () => crashes.map(([name]) => name)

test("a plain error goes to the console each time and to the error log once, under the hook's name", () => {
	fresh()
	logCaught(new TypeError("a bug"), "plainHook", "[btr] label")
	logCaught(new TypeError("a bug"), "plainHook", "[btr] label")

	assert.equal(logged.length, 2)
	assert.deepEqual(crashNames(), ["plainHook"])
	assert.match(String(crashes[0]?.[1]), /TypeError: a bug/)
})

test("a ShapeError is a shape report, not a crash", () => {
	fresh()
	logCaught(new ShapeError("shapeFeature", "a field"), "shapeHook")

	assert.deepEqual(shapes, [["shapeFeature", "a field"]])
	assert.deepEqual(crashes, [])
})

test("a hook added outside an injected function is still reported", () => {
	fresh()
	logCaught(new TypeError("no owner"), "")
	assert.deepEqual(crashNames(), ["page hook"])
})

test("a fetch handler's crash is reported under the function that added its transform", async () => {
	fresh()

	const transform = asOwner("fetchFeature", () =>
		own((request: PageRequest) => {
			request.onResponse.push(() => {
				throw new TypeError("handler bug")
			})
		}),
	)

	const res = await hookedFetch(answer, [URL], [transform])

	assert.deepEqual(await res.json(), { data: [] })
	assert.deepEqual(crashNames(), ["fetchFeature"])
	assert.match(String(crashes[0]?.[1]), /handler bug/)
})

test("each transform's handlers keep their own name", async () => {
	fresh()

	const quiet = asOwner("quietFeature", () =>
		own((request: PageRequest) => {
			request.onRead.push(() => {})
		}),
	)
	const failing = asOwner("readFeature", () =>
		own((request: PageRequest) => {
			request.onRead.push(() => {
				throw new TypeError("read bug")
			})
		}),
	)

	await (await hookedFetch(answer, [URL], [quiet, failing])).json()
	assert.deepEqual(crashNames(), ["readFeature"])
})

test("a handler's rejected promise is reported too, and the page still gets its answer", async () => {
	fresh()

	const transform = asOwner("waitFeature", () =>
		own((request: PageRequest) => {
			request.onResponse.push(() => Promise.reject(new TypeError("async bug")))
		}),
	)

	assert.deepEqual(await (await hookedFetch(answer, [URL], [transform])).json(), { data: [] })
	assert.deepEqual(crashNames(), ["waitFeature"])
})

test("the page's own fetch failing is not reported as ours", async () => {
	fresh()

	const transform = asOwner("offlineFeature", () =>
		own((request: PageRequest) => {
			request.onResponse.push(() => {})
		}),
	)
	const offline = () => Promise.reject(new TypeError("Failed to fetch"))

	await assert.rejects(hookedFetch(offline, [URL], [transform]))
	assert.deepEqual(crashes, [])
})

test("a constructor hook's crash is reported and the render kept, a component's own error is passed on", () => {
	fresh()

	asOwner("reactFeature", () => {
		reactHook.hijackConstructor<{ btrHookThrows?: unknown }>(
			(props) => "btrHookThrows" in props,
			(target, thisArg, args) => {
				target.apply(thisArg, args)
				throw new TypeError("hook bug")
			},
		)

		reactHook.hijackConstructor<{ btrRenderThrows?: unknown }>(
			(props) => "btrRenderThrows" in props,
			(target, thisArg, args) => target.apply(thisArg, args),
		)
	})

	const render = () => "rendered"
	const broken = () => {
		throw new TypeError("Roblox's bug")
	}

	assert.throws(() => reactHook.nextConstructorReplace(broken, 0, null, [{ btrRenderThrows: 1 }]))
	assert.deepEqual(crashes, [])

	assert.equal(reactHook.nextConstructorReplace(render, 0, null, [{ btrHookThrows: 1 }]), "rendered")
	assert.deepEqual(crashNames(), ["reactFeature"])
})

test("an injected element callback's crash is reported under its owner", () => {
	fresh()

	asOwner("injectFeature", () =>
		reactHook.inject(".btr-test-target", () => {
			throw new TypeError("inject bug")
		}),
	)

	const createElement = (type: unknown, props: unknown) => ({
		$$typeof: Symbol.for("react.element"),
		type,
		props,
	})
	reactHook.onCreateElement(createElement, null, ["div", { className: "btr-test-target" }])

	assert.deepEqual(crashNames(), ["injectFeature"])
})

test("an Angular value hook's crash is reported under its owner", () => {
	fresh()

	asOwner("angularFeature", () =>
		angularHook.hijackModule("btrTestModule", {
			btrTestConstant: () => {
				throw new TypeError("angular bug")
			},
		}),
	)

	angularHook.initModule({
		name: "btrTestModule",
		_invokeQueue: [[null, "constant", ["btrTestConstant", 1]]],
		_configBlocks: [],
		config: () => {
			throw new Error("unused")
		},
	})

	assert.deepEqual(crashNames(), ["angularFeature"])
})
