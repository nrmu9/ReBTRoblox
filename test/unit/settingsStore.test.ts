import { stored, writes, writeExternally } from "./settingsStorage"
import { test } from "node:test"
import assert from "node:assert/strict"
import type { Migration } from "@/platform/settings/migrations"
import { toUserId } from "@/api/ids"

// Imported once the fake storage is in: static imports in a shared chunk would load first.
const { SETTINGS } = await import("@/platform/settings")
const { MIGRATIONS } = await import("@/platform/settings/migrations")
const { makePayload, MIGRATIONS_KEY, readLegacy, readPayload, STORAGE_KEY } =
	await import("@/platform/settings/store")

const SAVE_WAIT_MS = 250

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const asObject = (map: Map<string, unknown> | null) => (map ? Object.fromEntries(map) : null)

test("only the current format is read", () => {
	assert.equal(readPayload(null), null)
	assert.equal(readPayload({ format: 2, values: {} }), null)
	assert.equal(readPayload({ format: 3 }), null)
	assert.deepEqual(asObject(readPayload({ format: 3, values: { "a.b": { v: 1 }, "a.c": 5 } })), {
		"a.b": 1,
	})
})

test("a Create choice from before its reset still goes back to the default", () => {
	const values = { "create.enabled": { v: false }, "profile.lastSeen": { v: false } }
	assert.deepEqual(asObject(readPayload({ format: 3, values })), { "profile.lastSeen": false })

	const kept = { "create.enabled": { v: false, ver: 2 } }
	assert.deepEqual(asObject(readPayload({ format: 3, values: kept })), { "create.enabled": false })
})

test("a migration recorded in storage does not run again", () => {
	const values = { "create.enabled": { v: false }, [MIGRATIONS_KEY]: ["create.enabled@2"] }
	assert.deepEqual(asObject(readPayload({ format: 3, values })), { "create.enabled": false })
})

test("migrations run in order and each only once", () => {
	const ran: string[] = []
	const migrations: Migration[] = [
		{
			id: "rename",
			run(values) {
				ran.push("rename")
				if (values["a.old"]) {
					values["a.new"] = values["a.old"]
					delete values["a.old"]
				}
			},
		},
		{
			id: "invert",
			run(values) {
				ran.push("invert")
				if (values["a.new"]) {
					values["a.new"] = { v: !values["a.new"].v }
				}
			},
		},
	]

	const fresh = readPayload({ format: 3, values: { "a.old": { v: true } } }, migrations)
	assert.deepEqual(asObject(fresh), { "a.new": false })
	assert.deepEqual(ran, ["rename", "invert"])

	ran.length = 0
	const half = readPayload(
		{ format: 3, values: { "a.new": { v: true }, [MIGRATIONS_KEY]: ["rename"] } },
		migrations,
	)
	assert.deepEqual(asObject(half), { "a.new": false })
	assert.deepEqual(ran, ["invert"])
})

test("what is saved records every migration and reads back unchanged", () => {
	const payload = makePayload(
		[
			["create.enabled", false],
			["profile.lastSeen", false],
		],
		1234,
	)

	assert.deepEqual(payload, {
		format: 3,
		values: {
			"create.enabled": { v: false, ver: 2 },
			"profile.lastSeen": { v: false },
			[MIGRATIONS_KEY]: MIGRATIONS.map((migration) => migration.id),
		},
		savedAt: 1234,
	})

	assert.deepEqual(asObject(readPayload(payload)), { "create.enabled": false, "profile.lastSeen": false })
})

test("the old nested format converts, keeping its version check", () => {
	assert.equal(readLegacy({ _version: 1, profile: {} }), null)

	const legacy = {
		_version: 2,
		create: { enabled: { value: false, default: false } },
		profile: {
			lastSeen: { value: false, default: false },
			instantJoin: { value: true, default: true },
		},
		gamedetails: { enabled: { value: false, default: false, version: 2 } },
	}

	assert.deepEqual(asObject(readLegacy(legacy)), {
		"profile.lastSeen": false,
		"gamedetails.enabled": false,
	})

	const bumped = { _version: 2, create: { enabled: { value: false, default: false, version: 2 } } }
	assert.deepEqual(asObject(readLegacy(bumped)), { "create.enabled": false })
})

const loadSettings = () => new Promise<void>((resolve) => SETTINGS.load(resolve))

const lastSaved = () => {
	const last = writes.at(-1)?.[STORAGE_KEY] as {
		format: number
		values: Record<string, unknown>
		savedAt: number
	}
	return last
}

test("loading applies what an older build saved, without writing", async () => {
	assert.ok(stored[STORAGE_KEY])
	await loadSettings()

	assert.ok(SETTINGS.loaded)
	assert.equal(SETTINGS.get("create.enabled"), true)
	assert.equal(SETTINGS.getIsDefault("create.enabled"), true)
	assert.equal(SETTINGS.get("profile.instantJoin"), false)
	assert.equal(SETTINGS.getIsDefault("profile.instantJoin"), false)
	assert.equal(SETTINGS.get("gamedetails.showServerRegion"), "ping")
	assert.equal(SETTINGS.get("profile.friendSort"), "default")

	await wait(SAVE_WAIT_MS)
	assert.equal(writes.length, 0)
})

test("changes are saved once, sparse, with the migrations recorded", async () => {
	const heard: unknown[] = []
	const stop = SETTINGS.onChange("home.friendsSecondRow", (value, isDefault, path) =>
		heard.push([value, isDefault, path]),
	)

	SETTINGS.set("home.friendsSecondRow", true)
	SETTINGS.set("profile.instantJoin", true)
	SETTINGS.set("create.enabled", false)
	stop()
	SETTINGS.set("home.friendsSecondRow", true)

	assert.deepEqual(heard, [[true, false, "home.friendsSecondRow"]])
	assert.equal(SETTINGS.getIsDefault("profile.instantJoin"), true)

	await wait(SAVE_WAIT_MS)
	assert.equal(writes.length, 1)

	const saved = lastSaved()
	assert.equal(saved.format, 3)
	assert.equal(typeof saved.savedAt, "number")
	assert.deepEqual(saved.values, {
		"create.enabled": { v: false, ver: 2 },
		"home.friendsSecondRow": { v: true },
		"gamedetails.showServerRegion": { v: "ping" },
		"profile.watchedUsers": { v: "[1]" },
		[MIGRATIONS_KEY]: ["create.enabled@2"],
	})
})

test("bad values are refused", () => {
	assert.throws(() => SETTINGS.setDynamic("gamedetails.showServerRegion", "regions"))
	assert.throws(() => SETTINGS.setDynamic("profile.instantJoin", "true"))
	assert.throws(() => SETTINGS.getDynamic("profile.instantJion"))
	assert.equal(SETTINGS.getDynamic("profile.instantJoin"), true)
})

test("the page never gets private settings", () => {
	assert.equal(SETTINGS.serialize().profile.watchedUsers, "[1]")
	assert.equal(SETTINGS.serializeForPage()["profile"]?.["watchedUsers"], undefined)
	assert.equal(SETTINGS.serializeForPage()["profile"]?.["instantJoin"], true)
})

test("a JSON setting is read and written as its value, and stored as text", async () => {
	const before = writes.length
	assert.deepEqual(SETTINGS.get("profile.watchedUsers"), [1])
	assert.equal(SETTINGS.get("profile.watchedUsers"), SETTINGS.get("profile.watchedUsers"))

	const heard: unknown[] = []
	const stop = SETTINGS.onChange("profile.watchedUsers", (ids) => heard.push(ids))
	SETTINGS.set("profile.watchedUsers", [toUserId(1), toUserId(2)])
	stop()

	assert.deepEqual(heard, [[1, 2]])
	assert.equal(SETTINGS.getDynamic("profile.watchedUsers"), "[1,2]")

	// The default is stored as "", so it reads as untouched.
	SETTINGS.set("profile.checkSpeeds", { "user:1": "fast" })
	SETTINGS.set("profile.checkSpeeds", {})
	assert.equal(SETTINGS.getDynamic("profile.checkSpeeds"), "")
	assert.equal(SETTINGS.getIsDefault("profile.checkSpeeds"), true)

	SETTINGS.setDynamic("profile.watchedUsers", "[1,")
	assert.deepEqual(SETTINGS.get("profile.watchedUsers"), [])
	SETTINGS.setDynamic("profile.watchedUsers", '[1,"2",-3]')
	assert.deepEqual(SETTINGS.get("profile.watchedUsers"), [1])

	SETTINGS.set("profile.watchedUsers", [toUserId(1)])
	await wait(SAVE_WAIT_MS)
	assert.equal(writes.length, before + 1)
	assert.deepEqual(lastSaved().values["profile.watchedUsers"], { v: "[1]" })
})

test("a write from another tab applies without being saved back", async () => {
	const before = writes.length
	const heard: string[] = []
	const stop = SETTINGS.onChange((_value, _isDefault, path) => heard.push(path))

	writeExternally({
		[STORAGE_KEY]: {
			format: 3,
			values: { "home.friendsSecondRow": { v: true }, "profile.lastSeen": { v: false } },
			savedAt: Date.now(),
		},
	})
	stop()

	// Left out of the write, so back to the default.
	assert.equal(SETTINGS.get("gamedetails.showServerRegion"), "none")
	assert.equal(SETTINGS.get("create.enabled"), true)
	assert.deepEqual(SETTINGS.get("profile.watchedUsers"), [])
	assert.equal(SETTINGS.get("profile.lastSeen"), false)
	assert.equal(SETTINGS.get("home.friendsSecondRow"), true)
	assert.deepEqual(heard.toSorted(), [
		"create.enabled",
		"gamedetails.showServerRegion",
		"profile.lastSeen",
		"profile.watchedUsers",
	])

	await wait(SAVE_WAIT_MS)
	assert.equal(writes.length, before)
})

test("reset puts everything back and saves", async () => {
	SETTINGS.resetToDefault()
	assert.equal(SETTINGS.get("profile.lastSeen"), true)

	await wait(SAVE_WAIT_MS)
	assert.deepEqual(lastSaved().values, { [MIGRATIONS_KEY]: ["create.enabled@2"] })
})
