import { test } from "node:test"
import assert from "node:assert/strict"
import { backgroundScript, contentScript } from "@/platform/messaging"
import { asRobloxClient } from "@/platform/netRules"
import { btrLocalStorage } from "@/platform/localStorage"
import { dateFormat, dateSince } from "@/util/date"
import { formatNumber } from "@/util"

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

const noListeners = { addListener() {}, removeListener() {} }

test("concurrent join lookups all wait for the client User-Agent rule", async () => {
	if (!IS_CHROME) {
		return
	}

	const rules = chrome.declarativeNetRequest as unknown as Record<string, unknown>
	const original = rules["updateSessionRules"]
	let ruleIn = false

	rules["updateSessionRules"] = async (options: chrome.declarativeNetRequest.UpdateRuleOptions) => {
		await tick(30)
		ruleIn = !!options.addRules?.length
	}

	try {
		const sentWithRule = await Promise.all(
			[1, 2, 3].map((n) => asRobloxClient(async () => (await tick(n), ruleIn))),
		)
		assert.deepEqual(sentWithRule, [true, true, true])
	} finally {
		rules["updateSessionRules"] = original
	}
})

test("a message sent on a port that died is sent again on a new one", () => {
	const runtime = chrome.runtime as unknown as Record<string, unknown>
	const original = runtime["connect"]
	const posted: unknown[] = []
	let ports = 0

	runtime["connect"] = () => {
		const dead = ports++ === 0
		return {
			onMessage: noListeners,
			onDisconnect: noListeners,
			disconnect() {},
			postMessage(message: unknown) {
				if (dead) {
					throw new Error("Attempt to postMessage on disconnected port")
				}
				posted.push(message)
			},
		}
	}

	try {
		backgroundScript.send("setSetting", { path: "general.theme", value: "dark", default: false })

		assert.equal(ports, 2)
		assert.deepEqual(posted, [
			{ name: "setSetting", data: { path: "general.theme", value: "dark", default: false } },
		])
	} finally {
		backgroundScript.disconnectPort()
		runtime["connect"] = original
	}
})

test("an async handler that ends without answering still ends its caller's wait", async () => {
	const posted: unknown[] = []
	const port = {
		onMessage: noListeners,
		onDisconnect: noListeners,
		postMessage: (message: unknown) => posted.push(message),
	} as unknown as chrome.runtime.Port

	contentScript.onPortAdded(port)
	contentScript.handlers.set("testSilent", async () => {})
	contentScript.handlers.set("testAnswers", async (_data, respond) => respond(5))

	try {
		contentScript.onPortMessage(port, { name: "testSilent", id: 1 })
		contentScript.onPortMessage(port, { name: "testAnswers", id: 2 })
		await tick()

		assert.deepEqual(posted, [
			{ id: 2, data: 5, final: true },
			{ id: 1, data: undefined, final: true },
		])
	} finally {
		contentScript.onPortRemoved(port)
		contentScript.handlers.delete("testSilent")
		contentScript.handlers.delete("testAnswers")
	}
})

test("the localStorage sweep runs at most once a day", () => {
	const stored = new Map<string, string>([
		["btr-old", "1"],
		["ReBTRoblox:gone", `expires=${Date.now() - 1};1`],
		["ReBTRoblox:kept", `expires=${Date.now() + 60e3};1`],
	])

	Object.assign(globalThis, {
		localStorage: {
			get length() {
				return stored.size
			},
			key: (index: number) => [...stored.keys()][index] ?? null,
			getItem: (key: string) => stored.get(key) ?? null,
			setItem: (key: string, value: string) => void stored.set(key, value),
			removeItem: (key: string) => void stored.delete(key),
		},
	})

	try {
		const now = Date.now()
		btrLocalStorage.refresh(now)
		assert.deepEqual([...stored.keys()].toSorted(), ["ReBTRoblox:kept", "ReBTRoblox:sweptAt"])

		stored.set("btr-old", "1")
		btrLocalStorage.refresh(now + 60e3)
		assert.ok(stored.has("btr-old"), "not swept again the same day")

		btrLocalStorage.refresh(now + 25 * 3600e3)
		assert.ok(!stored.has("btr-old"), "swept again a day later")
	} finally {
		Reflect.deleteProperty(globalThis, "localStorage")
	}
})

test("a time zone half an hour off UTC keeps its minutes", () => {
	const zone = process.env["TZ"]
	const january = new Date(Date.UTC(2026, 0, 15, 12))

	try {
		process.env["TZ"] = "Asia/Kolkata"
		assert.equal(dateFormat(january, "Z"), "+0530")

		process.env["TZ"] = "America/St_Johns"
		assert.equal(dateFormat(january, "Z"), "-0330")

		process.env["TZ"] = "UTC"
		assert.equal(dateFormat(january, "Z"), "+0000")
	} finally {
		if (zone === undefined) {
			delete process.env["TZ"]
		} else {
			process.env["TZ"] = zone
		}
	}
})

test("time since is said in whole units", () => {
	const now = Date.UTC(2026, 5, 1)
	const day = 24 * 3600e3

	assert.equal(dateSince(now, now), "Just now")
	assert.equal(dateSince(now + 5000, now), "Just now")
	assert.equal(dateSince(now - 1000, now), "1 second ago")
	assert.equal(dateSince(now - 90e3, now), "1 minute ago")
	assert.equal(dateSince(now - 2 * day, now), "2 days ago")
	assert.equal(dateSince(now - 15 * day, now), "2 weeks ago")
	assert.equal(dateSince(now - 400 * day, now), "1 year ago")
	assert.equal(dateSince(new Date(now - 3 * 3600e3), new Date(now)), "3 hours ago")
})

test("numbers are grouped, and text that isn't a number is left alone", () => {
	assert.equal(formatNumber(1234567.5), "1,234,567.5")
	assert.equal(formatNumber("12345678901234567890.25"), "12,345,678,901,234,567,890.25")
	assert.equal(formatNumber(0.125), "0.125")
	assert.equal(formatNumber("n/a"), "n/a")
	assert.equal(formatNumber(""), "")
})
