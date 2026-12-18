import { writeExternally, stored } from "./settingsStorage"
import { test } from "node:test"
import assert from "node:assert/strict"
import { toUserId } from "@/api/ids"

const ME = toUserId(7)

const attributes: Record<string, string> = { "data-user-balance-robux": "5" }
const dialogData = {
	getAttribute: (name: string) => attributes[name] ?? null,
	setAttribute: (name: string, value: string) => void (attributes[name] = value),
}

const page = Object.assign(new EventTarget(), {
	hidden: false,
	getElementById: (id: string) => (id === "ItemPurchaseAjaxData" ? dialogData : null),
})

let robux = 5
let asked = 0
let headerRefreshes = 0
let refusing = false

Object.assign(globalThis, {
	Node: EventTarget,
	window: globalThis,
	document: page,
	fetch: () => {
		asked++
		return Promise.resolve(
			refusing ? new Response(null, { status: 429 }) : new Response(JSON.stringify({ robux })),
		)
	},
})

const events = new EventTarget()
Object.assign(globalThis, {
	addEventListener: events.addEventListener.bind(events),
	removeEventListener: events.removeEventListener.bind(events),
	dispatchEvent: events.dispatchEvent.bind(events),
})

/** Roblox's header asks on this event. Each answer is worth this much more than the last. */
let earnings = 0
events.addEventListener("navigation-update-user-currency", () => {
	headerRefreshes++
	setTimeout(() => {
		robux += earnings
		page.dispatchEvent(
			new CustomEvent("btroblox/content/robloxResponse", {
				detail: ["https://economy.roblox.com/v1/users/7/currency", { robux }],
			}),
		)
	})
})

/** When the page loaded. Long ago, apart from the test of a new page. */
const loadedAt = (value: number) =>
	Object.defineProperty(performance, "timeOrigin", { configurable: true, value })

loadedAt(0)

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

const returnToTab = async () => {
	page.hidden = false
	page.dispatchEvent(new Event("visibilitychange"))
	events.dispatchEvent(new Event("focus"))
	await settle()
}

// Its imports listen on the page as they load.
const { startRobuxRefresh } = await import("@/features/robux/autoRefresh")
startRobuxRefresh(ME, new AbortController().signal)

test("a page that just loaded doesn't ask", async () => {
	loadedAt(Date.now())
	await returnToTab()
	assert.equal(asked, 0)
	assert.equal(headerRefreshes, 0)
	loadedAt(0)
})

test("coming back asks once, and every copy follows the new balance", async () => {
	robux = 900
	await returnToTab()
	assert.equal(asked, 1)
	assert.equal(headerRefreshes, 1)
	assert.equal(attributes["data-user-balance-robux"], "900")
	assert.deepEqual({ ...(stored["robuxBalance"] as object), at: 0 }, { userId: 7, robux: 900, at: 0 })

	await returnToTab()
	assert.equal(asked, 1)
	assert.equal(headerRefreshes, 1)
})

test("a balance another tab learned is used without asking", async () => {
	robux = 400
	writeExternally({ robuxBalance: { userId: 7, robux: 400, at: Date.now() } })
	await settle()
	assert.equal(asked, 1)
	assert.equal(headerRefreshes, 2)
	assert.equal(attributes["data-user-balance-robux"], "400")
})

test("older news and another account's balance are left out", async () => {
	writeExternally({ robuxBalance: { userId: 7, robux: 1, at: Date.now() - 60_000 } })
	writeExternally({ robuxBalance: { userId: 8, robux: 2, at: Date.now() } })
	await settle()
	assert.equal(headerRefreshes, 2)
	assert.equal(attributes["data-user-balance-robux"], "400")
})

test("a hidden tab waits until it is shown", async () => {
	page.hidden = true
	robux = 650
	writeExternally({ robuxBalance: { userId: 7, robux: 650, at: Date.now() } })
	await settle()
	assert.equal(headerRefreshes, 2)

	await returnToTab()
	assert.equal(asked, 1)
	assert.equal(headerRefreshes, 3)
	assert.equal(attributes["data-user-balance-robux"], "650")
})

test("something bought elsewhere asks right away", async () => {
	robux = 50
	writeExternally({ assetOwnershipChangedAt: Date.now() })
	await settle()
	assert.equal(asked, 2)
	assert.equal(headerRefreshes, 4)
	assert.equal(attributes["data-user-balance-robux"], "50")
})

test("a balance that moves with every answer doesn't keep asking", async () => {
	const before = headerRefreshes
	earnings = 1
	robux = 100
	writeExternally({ assetOwnershipChangedAt: Date.now() + 1 })
	await settle()
	await settle()
	assert.equal(headerRefreshes, before + 1)
	assert.equal(attributes["data-user-balance-robux"], "101")
	// Sharing the header's own answer would set off another window, and that one this.
	assert.equal((stored["robuxBalance"] as { robux: number }).robux, 100)
})

test("a refused check is dropped, and the next one waits its turn", async () => {
	earnings = 0
	refusing = true
	const before = { asked, headerRefreshes }
	const realNow = Date.now
	let now = realNow() + 60_000
	Date.now = () => now

	await returnToTab()
	assert.equal(asked, before.asked + 1)
	assert.equal(headerRefreshes, before.headerRefreshes)

	refusing = false
	robux = 70
	await returnToTab()
	assert.equal(asked, before.asked + 1)

	now += 31_000
	await returnToTab()
	assert.equal(asked, before.asked + 2)
	assert.equal(attributes["data-user-balance-robux"], "70")
	Date.now = realNow
})
