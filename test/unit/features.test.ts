import { test } from "node:test"
import assert from "node:assert/strict"
import { defineFeature, type FeatureContext, type FeatureDefinition } from "@/runtime/define"
import type { SettingPath } from "@/platform/settings"
import type { FeatureId } from "@/features"
import { createFeatureRuntime, featureError, type RuntimeDeps } from "@/runtime/featureRuntime"
import { EAGER_HOOKS } from "@/pageWorld/eagerHooks"
import { eagerHookProblems } from "@/runtime/eager"
import { cacheRobuxAmountFeature, higherRobuxPrecisionFeature } from "@/features/robux/balanceHooks"
import { createPageFeatures, type GroupExports } from "@/runtime/pageFeatures"
import { PAGE_GROUPS } from "@/features/pageGroups"
import { readdirSync } from "node:fs"

const harness = (settings: Record<string, unknown> = {}) => {
	const listeners = new Map<string, Set<(value: unknown) => void>>()
	const reports: Error[] = []
	const hooks: string[] = []
	const watches: { selector: string; fn: (element: Element) => void; signal: AbortSignal }[] = []
	const waits: { selector: string; signal: AbortSignal }[] = []
	const observers: { target: Node; fn: (records: MutationRecord[]) => void; signal: AbortSignal }[] = []

	// Made-up paths and loose values, so the runtime is tested apart from the real settings.
	const deps = {
		getSetting: (path: string) => {
			if (!(path in settings)) {
				throw new TypeError(`'${path}' is not a valid setting`)
			}
			return settings[path]
		},
		onSettingChange: (path: string, fn: (value: unknown) => void) => {
			const set = listeners.get(path) ?? new Set()
			listeners.set(path, set)
			set.add(fn)
			return () => set.delete(fn)
		},
		callPageHook: (name: string) => hooks.push(name),
		watch: (selector: string, fn: (element: Element) => void, { signal }: { signal: AbortSignal }) =>
			watches.push({ selector, fn, signal }),
		waitFor: (selector: string, { signal }: { signal: AbortSignal }) => {
			waits.push({ selector, signal })
			return Promise.resolve(null)
		},
		observe: (
			target: Node,
			_options: MutationObserverInit,
			fn: (records: MutationRecord[]) => void,
			{ signal }: { signal: AbortSignal },
		) => observers.push({ target, fn, signal }),
		report: (error: Error) => reports.push(error),
		warn: () => {},
	} as unknown as RuntimeDeps

	const set = (path: string, value: unknown) => {
		settings[path] = value
		for (const fn of listeners.get(path) ?? []) {
			fn(value)
		}
	}

	const listenerCount = (path: string) => listeners.get(path)?.size ?? 0

	return { deps, reports, hooks, watches, waits, observers, set, listenerCount }
}

const feature = (
	overrides: Omit<Partial<FeatureDefinition>, "settings"> &
		Pick<FeatureDefinition, "id"> & { settings?: string | string[] },
) => {
	const { settings, ...rest } = overrides
	return defineFeature({
		pages: "profile",
		...rest,
		...(settings ? { settings: settings as SettingPath | SettingPath[] } : {}),
	} as FeatureDefinition)
}

const throws = (fn: () => unknown) => {
	try {
		fn()
	} catch {
		return true
	}
	return false
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test("a feature that throws or rejects stops only itself, and is reported by id", async () => {
	const { deps, reports } = harness()
	const ran: string[] = []

	const runtime = createFeatureRuntime(
		[
			feature({
				id: "sync",
				run: () => {
					throw new TypeError("boom")
				},
			}),
			feature({
				id: "async",
				run: async () => {
					await flush()
					throw new Error("later")
				},
			}),
			feature({ id: "fine", run: () => void ran.push("fine") }),
		],
		deps,
	)

	runtime.load("www", "profile", ["1"])
	await flush()
	await flush()

	assert.deepEqual(ran, ["fine"])
	assert.deepEqual(
		reports.map((error) => `${error.name}: ${error.message}`),
		["TypeError: [sync] boom", "Error: [async] later"],
	)
})

test("features start in list order, each page hook before its run", () => {
	const { deps, hooks } = harness()
	const order: string[] = []

	const runtime = createFeatureRuntime(
		["a", "b", "c"].map((id) =>
			feature({
				id,
				page: { name: "voiceStatus" },
				run: () => void order.push(`${id}:${hooks.length}`),
			}),
		),
		deps,
	)

	runtime.load("www", "profile", [])

	assert.deepEqual(order, ["a:1", "b:2", "c:3"])
})

test("reset aborts page features and the next load starts them with its params", () => {
	const { deps } = harness()
	const runs: FeatureContext[] = []

	const runtime = createFeatureRuntime(
		[
			feature({ id: "page", run: (ctx) => void runs.push(ctx) }),
			defineFeature({ id: "site", pages: "www", run: (ctx) => void runs.push(ctx) }),
		],
		deps,
	)

	runtime.load("www", "profile", ["1"])
	const [first, site] = runs

	runtime.reset()
	assert.equal(first?.signal.aborted, true)
	assert.equal(site?.signal.aborted, false)

	runtime.load("www", "profile", ["2"])

	assert.equal(runs.length, 3, "the site-wide feature runs once per document")
	assert.deepEqual(runs[2]?.params, ["2"])
	assert.equal(runs[2]?.signal.aborted, false)
})

test("only features for this page or site start", () => {
	const { deps } = harness()
	const ran: string[] = []
	const run = (ctx: FeatureContext) => void ran.push(ctx.id)

	const runtime = createFeatureRuntime(
		[
			feature({ id: "profile", run }),
			feature({ id: "game", pages: "gamedetails", run }),
			defineFeature({ id: "create", pages: "create", run }),
			defineFeature({ id: "www", pages: "www", run }),
		],
		deps,
	)

	runtime.load("www", "profile", [])
	runtime.reset()
	runtime.load("www", null, [])

	assert.deepEqual(ran, ["profile", "www"])
})

test("a setting turned off stops the feature and turned on starts it again", () => {
	const { deps, set } = harness({ "group.a": true, "group.b": true })
	const runs: FeatureContext[] = []

	const runtime = createFeatureRuntime(
		[feature({ id: "both", settings: ["group.a", "group.b"], run: (ctx) => void runs.push(ctx) })],
		deps,
	)

	runtime.load("www", "profile", ["1"])
	assert.equal(runs.length, 1)

	set("group.b", false)
	assert.equal(runs[0]?.signal.aborted, true)
	assert.equal(runtime.isRunning("both"), false)

	set("group.a", false)
	set("group.b", true)
	assert.equal(runs.length, 1, "every setting must be on")

	set("group.a", true)
	assert.equal(runs.length, 2)
	assert.deepEqual(runs[1]?.params, ["1"])
})

test("a setting turned on elsewhere waits until its page loads", () => {
	const { deps, set } = harness({ "group.a": false })
	let runs = 0

	const runtime = createFeatureRuntime(
		[feature({ id: "a", settings: "group.a", run: () => void runs++ })],
		deps,
	)

	runtime.load("www", "home", [])
	set("group.a", true)
	assert.equal(runs, 0)

	runtime.reset()
	runtime.load("www", "profile", [])
	assert.equal(runs, 1)
})

test("a feature that isn't live keeps running until the next load", () => {
	const { deps, set } = harness({ "group.a": true })
	const runs: FeatureContext[] = []

	const runtime = createFeatureRuntime(
		[feature({ id: "a", settings: "group.a", live: false, run: (ctx) => void runs.push(ctx) })],
		deps,
	)

	runtime.load("www", "profile", [])
	set("group.a", false)
	assert.equal(runs[0]?.signal.aborted, false)

	runtime.reset()
	runtime.load("www", "profile", [])
	assert.equal(runs.length, 1)
})

test("a setting of none is off, and an unknown setting is off and reported", () => {
	const { deps, reports } = harness({ "group.choice": "none" })
	let runs = 0

	const runtime = createFeatureRuntime(
		[
			feature({ id: "choice", settings: "group.choice", run: () => void runs++ }),
			feature({ id: "typo", settings: "group.missing", run: () => void runs++ }),
		],
		deps,
	)

	runtime.load("www", "profile", [])

	assert.equal(runs, 0)
	assert.equal(reports.length, 1)
	assert.ok(reports[0]?.message.startsWith("[typo]"))
})

test("helpers clean up with the signal and report their errors by id", () => {
	const { deps, reports, watches, set, listenerCount } = harness({ "group.a": true, "group.extra": 1 })
	const target = new EventTarget()
	const events: string[] = []

	const runtime = createFeatureRuntime(
		[
			feature({
				id: "helpers",
				settings: "group.a",
				run: (ctx) => {
					ctx.on(target, "click", () => void events.push("ping"))
					ctx.onSettingChange(
						"group.extra" as SettingPath,
						(value) => void events.push(`extra ${value}`),
					)
					ctx.watch(".x", () => {
						throw new Error("bad element")
					})
				},
			}),
		],
		deps,
	)

	runtime.load("www", "profile", [])
	target.dispatchEvent(new Event("click"))
	set("group.extra", 2)
	watches[0]?.fn({} as Element)

	assert.deepEqual(events, ["ping", "extra 2"])
	assert.equal(reports[0]?.message, "[helpers] bad element")

	set("group.a", false)
	assert.equal(watches[0]?.signal.aborted, true)
	assert.equal(listenerCount("group.extra"), 0)

	target.dispatchEvent(new Event("click"))
	assert.deepEqual(events, ["ping", "extra 2"])
})

test("waitFor and observe stop with the feature, and observer errors are reported by id", async () => {
	const { deps, reports, waits, observers, set } = harness({ "group.a": true })
	const target = {} as Node
	let found: Element | null | undefined

	const runtime = createFeatureRuntime(
		[
			feature({
				id: "observing",
				settings: "group.a",
				run: async (ctx) => {
					ctx.observe(target, { childList: true }, () => {
						throw new Error("bad records")
					})
					found = await ctx.waitFor(".later")
				},
			}),
		],
		deps,
	)

	runtime.load("www", "profile", [])
	await Promise.resolve()

	assert.equal(found, null)
	assert.equal(waits[0]?.selector, ".later")
	assert.equal(observers[0]?.target, target)

	observers[0]?.fn([])
	assert.equal(reports[0]?.message, "[observing] bad records")

	set("group.a", false)
	assert.equal(waits[0]?.signal.aborted, true)
	assert.equal(observers[0]?.signal.aborted, true)
})

test("an abort that ends a run is not an error", async () => {
	const { deps, reports } = harness()

	const runtime = createFeatureRuntime(
		[
			feature({
				id: "waits",
				run: ({ signal }) =>
					new Promise((_resolve, reject) =>
						signal.addEventListener("abort", () => reject(new Error("aborted"))),
					),
			}),
		],
		deps,
	)

	runtime.load("www", "profile", [])
	runtime.reset()
	await flush()

	assert.deepEqual(reports, [])
})

test("definitions are checked", () => {
	assert.ok(throws(() => defineFeature({ id: "mixed", pages: ["www", "profile"] })))
	assert.ok(throws(() => defineFeature({ id: "", pages: "profile" })))
	assert.ok(
		throws(() =>
			createFeatureRuntime([feature({ id: "twice" }), feature({ id: "twice" })], harness().deps),
		),
	)
})

test("the error keeps its stack and says which feature", () => {
	const source = new RangeError("too far")
	const error = featureError("feat", source)

	assert.equal(error.name, "RangeError")
	assert.equal(error.message, "[feat] too far")
	assert.equal(error.stack, source.stack)
	assert.equal(featureError("feat", { a: 1 }).message, '[feat] {"a":1}')
})

test("eager page hooks match what the page world installs at document_start", () => {
	// The full list pulls in the whole content script, which needs a DOM. The dev build checks it.
	assert.deepEqual(
		eagerHookProblems([cacheRobuxAmountFeature, higherRobuxPrecisionFeature], EAGER_HOOKS),
		[],
	)

	const hooked = defineFeature({
		id: "x",
		pages: "www",
		page: { name: "cacheRobuxAmount", eager: true },
	})

	// The settings come from EAGER_HOOKS, so only a hand-made Feature can disagree with it.
	assert.deepEqual(hooked.settings, ["general.cacheRobuxAmount"])
	assert.deepEqual(eagerHookProblems([hooked], EAGER_HOOKS), [])
	const drifted = { ...hooked, settings: ["general.other" as SettingPath] }
	assert.equal(eagerHookProblems([drifted], EAGER_HOOKS).length, 1)
	assert.equal(eagerHookProblems([hooked], []).length, 1)
})

test("features added later join the running page and their settings", () => {
	const { deps, set } = harness({ "profile.on": true })
	const ran: string[] = []
	const runtime = createFeatureRuntime([feature({ id: "site", pages: "www" })], deps)

	runtime.load("www", "profile", ["1"])
	runtime.add([
		feature({ id: "here", settings: "profile.on", run: (ctx) => void ran.push(`here:${ctx.params[0]}`) }),
		feature({ id: "elsewhere", pages: "home", run: () => void ran.push("elsewhere") }),
	])

	assert.deepEqual(ran, ["here:1"])
	set("profile.on", false)
	assert.equal(runtime.isRunning("here"), false)
	set("profile.on", true)
	assert.equal(runtime.isRunning("here"), true)
	assert.ok(throws(() => runtime.add([feature({ id: "site" })])))
})

test("a page group's code loads once, and each of its pages adds its own list once", async () => {
	const { deps } = harness()
	const loads: string[] = []
	let fail = true
	const lists: GroupExports = {
		profile: [feature({ id: "onProfile" })],
		friends: [feature({ id: "onFriends", pages: "friends" })],
	}
	const pages = createPageFeatures({ profile: "people", friends: "people", home: "home" }, (group) => {
		loads.push(group)
		if (group === "home" && fail) {
			fail = false
			return Promise.reject(new Error("chunk failed"))
		}
		return Promise.resolve(group === "people" ? lists : {})
	})
	const runtime = createFeatureRuntime([], deps)

	runtime.load("www", "profile", [])
	await pages.open("profile", runtime)
	assert.equal(runtime.isRunning("onProfile"), true)

	runtime.reset()
	runtime.load("www", "friends", [])
	await pages.open("friends", runtime)
	await pages.open("profile", runtime)
	assert.equal(runtime.isRunning("onFriends"), true)
	assert.equal(runtime.isRunning("onProfile"), false)

	await assert.rejects(pages.open("home", runtime))
	await pages.open("home", runtime)
	await pages.open("account", runtime)
	assert.deepEqual(loads, ["people", "home", "home"])
})

test("every file in src/features/pages is a page group", () => {
	const files = readdirSync("src/features/pages").map((file) => file.replace(/\.ts$/, ""))
	assert.deepEqual(new Set(Object.values(PAGE_GROUPS)), new Set(files))
})

// Never called: these lines only have to fail the typecheck.
export const typeChecks = () => {
	// @ts-expect-error a setting that doesn't exist
	defineFeature({ id: "x", pages: "www", settings: "profile.instantJion" })
	// @ts-expect-error a page that doesn't exist
	defineFeature({ id: "x", pages: "profil" })
	// @ts-expect-error an eager hook's settings come from EAGER_HOOKS
	defineFeature({
		id: "x",
		pages: "www",
		settings: "general.cacheRobuxAmount",
		page: { name: "cacheRobuxAmount", eager: true },
	})
	// @ts-expect-error a hook EAGER_HOOKS doesn't install at document_start
	defineFeature({ id: "x", pages: "www", page: { name: "initReactFriends", eager: true } })
	defineFeature({
		id: "x",
		pages: "profile",
		settings: "profile.instantJoin",
		run: (ctx) => {
			const on: boolean = ctx.settings.get("profile.instantJoin")
			// @ts-expect-error a choice setting is a string
			const wrong: boolean = ctx.settings.get("gamedetails.showServerRegion")
			return void [on, wrong]
		},
	})

	const known: FeatureId = "instantJoin"
	// @ts-expect-error a feature id that doesn't exist
	const typo: FeatureId = "instantJion"
	return [known, typo]
}
