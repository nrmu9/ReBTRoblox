import { test } from "node:test"
import assert from "node:assert/strict"
import { isSlashShortcut, type SlashKeyEvent } from "@/features/search/slashKey"

const key = (overrides: Partial<SlashKeyEvent> = {}): SlashKeyEvent => ({
	key: "/",
	ctrlKey: false,
	altKey: false,
	metaKey: false,
	isComposing: false,
	defaultPrevented: false,
	...overrides,
})

const free = { typing: false, dialogOpen: false }

test("/ on the page jumps to search", () => {
	assert.equal(isSlashShortcut(key(), free), true)
})

test("Other keys don't", () => {
	assert.equal(isSlashShortcut(key({ key: "?" }), free), false)
	assert.equal(isSlashShortcut(key({ key: "s" }), free), false)
})

test("/ typed into a field stays in the field", () => {
	assert.equal(isSlashShortcut(key(), { typing: true, dialogOpen: false }), false)
})

test("An open dialog keeps the key", () => {
	assert.equal(isSlashShortcut(key(), { typing: false, dialogOpen: true }), false)
})

test("Ctrl, Alt and Cmd leave it alone", () => {
	assert.equal(isSlashShortcut(key({ ctrlKey: true }), free), false)
	assert.equal(isSlashShortcut(key({ altKey: true }), free), false)
	assert.equal(isSlashShortcut(key({ metaKey: true }), free), false)
})

test("A key the page already handled, or one mid-composition, is skipped", () => {
	assert.equal(isSlashShortcut(key({ defaultPrevented: true }), free), false)
	assert.equal(isSlashShortcut(key({ isComposing: true }), free), false)
})
