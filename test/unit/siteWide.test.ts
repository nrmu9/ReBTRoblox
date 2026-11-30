import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { storage, type StorageChanges } from "@/core/extensionStorage"
import { emit, listen } from "@/core/btrEvents"
import { eagerHookProblems } from "@/core/features/eager"
import { EAGER_HOOKS } from "@/entries/inject/eagerHooks"
import type { FeatureId } from "@/feat/features"
import { SETTINGS_PAGES, type SettingsPageName } from "@/feat/settingsPanel/pageNames"
import {
	createWebpackHookFeature,
	fixChatMessagesFeature,
	hideFriendActivityFeature,
	reactFriendsFeature,
	removeAccessoryLimitsFeature,
} from "@/feat/siteHooks"

type Listener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void

const stored: Record<string, unknown> = {}
const listeners = new Set<Listener>()

const change = (items: Record<string, unknown>, area = "local") => {
	const changes = Object.fromEntries(
		Object.entries(items).map(([key, value]) => [key, { oldValue: stored[key], newValue: value }]),
	)

	if (area === "local") {
		Object.assign(stored, items)
	}

	for (const fn of listeners) {
		fn(changes, area)
	}
}

Object.assign(chrome.storage, {
	local: {
		get(keys: string | string[] | null, done: (items: Record<string, unknown>) => void) {
			const wanted = keys === null ? Object.keys(stored) : typeof keys === "string" ? [keys] : keys
			done(Object.fromEntries(wanted.filter((key) => key in stored).map((key) => [key, stored[key]])))
		},
		set(items: Record<string, unknown>, done: () => void) {
			change(items)
			done()
		},
		remove(keys: string | string[], done: () => void) {
			for (const key of typeof keys === "string" ? [keys] : keys) {
				delete stored[key]
			}
			done()
		},
	},
	onChanged: {
		addListener: (fn: Listener) => listeners.add(fn),
		removeListener: (fn: Listener) => listeners.delete(fn),
	},
})

test("storage reads what was written, by key, and missing keys come back absent", async () => {
	await storage.set("whatsNew", { from: "4.0.0", to: "4.1.0" })
	await storage.setMany({ activityLevelDismissed: 2, "presence:5": [] })

	assert.deepEqual(await storage.get(["whatsNew", "activityLevelDismissed", "rateLimits"]), {
		whatsNew: { from: "4.0.0", to: "4.1.0" },
		activityLevelDismissed: 2,
	})
	assert.ok("presence:5" in (await storage.getAll()))

	await storage.remove(["whatsNew", "presence:5"])
	assert.deepEqual(await storage.get("whatsNew"), {})
})

test("storage.onChanged hears only its keys in the local area, until stopped or aborted", () => {
	const heard: StorageChanges<"whatsNew" | "errorLog">[] = []
	const controller = new AbortController()

	const stop = storage.onChanged(["whatsNew", "errorLog"], (changes) => heard.push(changes))
	storage.onChanged("whatsNew", (changes) => heard.push(changes), { signal: controller.signal })

	change({ rateLimits: {} })
	change({ whatsNew: { from: "1", to: "2" } }, "sync")
	assert.equal(heard.length, 0)

	change({ errorLog: [] })
	assert.equal(heard.length, 1)
	assert.deepEqual(heard[0].errorLog?.newValue, [])

	change({ whatsNew: { from: "1", to: "2" } })
	assert.equal(heard.length, 3)

	stop()
	controller.abort()
	change({ whatsNew: { from: "2", to: "3" } })
	assert.equal(heard.length, 3)
})

test("btr events carry a checked detail; one a page script made up opens the general page", () => {
	globalThis.document = new EventTarget() as Document
	const heard: (SettingsPageName | undefined)[] = []

	listen("btr-open-settings", (page) => heard.push(page))
	emit("btr-open-settings", "activity")
	emit("btr-open-settings")
	document.dispatchEvent(new CustomEvent("btr-open-settings", { detail: "<img onerror>" }))

	assert.deepEqual(heard, ["activity", undefined, undefined])
})

test("the settings page names are the panel's pages", () => {
	const markup = readFileSync(resolve("src/feat/settingsPanel/markup.ts"), "utf8")
	const names = [...markup.matchAll(/<page\b[^>]*?\sname="([^"]+)"/g)].map((match) => match[1])

	assert.deepEqual(names, [...SETTINGS_PAGES])
})

test("site-wide eager hooks match EAGER_HOOKS", () => {
	const hooks = [
		reactFriendsFeature,
		hideFriendActivityFeature,
		removeAccessoryLimitsFeature,
		fixChatMessagesFeature,
		createWebpackHookFeature,
	]

	assert.deepEqual(eagerHookProblems(hooks, EAGER_HOOKS), [])
})

// Never called: these lines only have to fail the typecheck.
export const typeChecks = () => {
	// @ts-expect-error a storage key that doesn't exist
	void storage.set("whatsNw", { from: "", to: "" })
	// @ts-expect-error a value of the wrong shape
	void storage.set("activityLevelDismissed", "2")
	// @ts-expect-error a per-user key needs a number
	void storage.get("avatarInventoryTimes.me")
	// @ts-expect-error an event that doesn't exist
	emit("btr-open-setting", "general")
	// @ts-expect-error a settings page that doesn't exist
	emit("btr-open-settings", "generl")
	// @ts-expect-error a site-wide feature id that doesn't exist
	const typo: FeatureId = "settingsModl"
	const known: FeatureId = "createSettingsMenu"
	return [typo, known]
}
