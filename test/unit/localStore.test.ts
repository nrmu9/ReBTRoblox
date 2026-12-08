import { test } from "node:test"
import assert from "node:assert/strict"
import {
	chooseLocalStore,
	createLocalStore,
	inPrivateWindow,
	recordKey,
	SWEPT_AT_KEY,
	type SiteStorage,
	type StoreArea,
} from "@/platform/localStorage"
import { readLocal } from "@/platform/localValues"
import { isPageReadable, isPageWritable } from "@/platform/pageLocalValues"
import { decodeSiteValue, MOVED_KEY } from "@/platform/siteLocalStorage"

const copy = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T))

type Listener = Parameters<StoreArea["onChanged"]>[1]

/** chrome.storage.local as every tab shares it. Changes reach every tab, the writer's too. */
const fakeArea = (initial: Record<string, unknown> = {}) => {
	const data: Record<string, unknown> = copy(initial)
	const listeners: Listener[] = []
	const writes: Record<string, unknown>[] = []

	const tab = (): StoreArea => ({
		get: async (keys) =>
			Object.fromEntries(keys.filter((key) => key in data).map((key) => [key, copy(data[key])])),
		set: async (items) => {
			writes.push(copy(items))
			const changes: Record<string, { newValue?: unknown }> = {}

			for (const [key, value] of Object.entries(items)) {
				data[key] = copy(value)
				changes[key] = { newValue: copy(value) }
			}

			await Promise.resolve()

			for (const fn of listeners) {
				fn(changes)
			}
		},
		onChanged: (_keys, fn) => void listeners.push(fn),
	})

	return { data, writes, tab }
}

const fakeSite = (entries: Record<string, string>) => {
	const map = new Map(Object.entries(entries))
	let walked = 0

	const site: SiteStorage = {
		get length() {
			return map.size
		},
		key: (index) => {
			walked++
			return [...map.keys()][index] ?? null
		},
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => void map.set(key, value),
		removeItem: (key) => void map.delete(key),
	}

	return { map, site, walked: () => walked }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test("values load once, read synchronously and expire", async () => {
	const now = Date.now()
	const area = fakeArea({
		[recordKey("search")]: { searchHistory: { value: [{ label: "a" }] } },
		[recordKey("account")]: {
			"hasPlus-1": { value: true, expires: now + 60e3 },
			"hasPlus-2": { value: true, expires: now - 1 },
			"hasPlus-3": { value: "not a boolean" },
		},
		[SWEPT_AT_KEY]: now,
	})
	const store = createLocalStore()

	assert.equal(store.getItem("searchHistory"), null, "nothing before it loads")
	await store.start({ area: area.tab() })

	assert.ok(store.isReady)
	assert.deepEqual(store.getItem("searchHistory"), [{ label: "a" }])
	assert.equal(store.getItem("hasPlus-1"), true)
	assert.equal(store.getItem("hasPlus-2"), null, "expired")
	assert.equal(store.getItem("hasPlus-3"), null, "fails its reader")
	assert.equal(area.writes.length, 0, "a recent sweep means nothing is written on load")
})

test("a read is a copy, so changing it changes nothing stored", async () => {
	const store = createLocalStore()
	await store.start({ area: fakeArea().tab() })

	store.setItem("dislikedPlaces", ["1"])
	store.getItem("dislikedPlaces")?.push("2")
	assert.deepEqual(store.getItem("dislikedPlaces"), ["1"])
})

test("writes rewrite only their own group and skip what didn't change", async () => {
	const area = fakeArea({ [SWEPT_AT_KEY]: Date.now() })
	const store = createLocalStore()
	await store.start({ area: area.tab() })

	store.setItem("searchHistory", [{ label: "a" }])
	store.setItem("spendingSide", "revenue")
	await store.flush()

	assert.deepEqual(area.writes, [
		{
			[recordKey("search")]: { searchHistory: { value: [{ label: "a" }] } },
			[recordKey("spending")]: { spendingSide: { value: "revenue" } },
		},
	])

	store.setItem("spendingSide", "revenue")
	store.removeItem("dislikedPlaces")
	await store.flush()
	assert.equal(area.writes.length, 1, "same value, and removing what isn't there")

	store.setItem("hasPlus-4", false, { expires: Date.now() + 60e3 })
	store.removeItem("spendingSide")
	await store.flush()

	assert.deepEqual(Object.keys(area.writes[1] ?? {}).toSorted(), [
		recordKey("account"),
		recordKey("spending"),
	])
	assert.deepEqual(area.data[recordKey("spending")], {})
})

test("a write is saved on its own soon after, a busy cache's a little later", async () => {
	const area = fakeArea({ [SWEPT_AT_KEY]: Date.now() })
	const store = createLocalStore()
	await store.start({ area: area.tab() })

	store.setItem("serverDetailsV4-job", { success: false, status: 12 }, { expires: Date.now() + 60e3 })
	await settle()
	assert.equal(area.writes.length, 0, "server details wait to be batched")

	store.setItem("dislikedPlaces", ["9"])
	await settle()
	assert.equal(area.writes.length, 1, "the pick saves at once and takes the waiting cache along")
	assert.ok(recordKey("servers") in (area.writes[0] ?? {}))
	assert.deepEqual(store.keysOf("serverDetailsV4-"), ["serverDetailsV4-job"])
})

test("another tab's writes arrive, and this tab's unsaved ones survive them", async () => {
	const area = fakeArea({ [SWEPT_AT_KEY]: Date.now() })
	const first = createLocalStore()
	const second = createLocalStore()
	await Promise.all([first.start({ area: area.tab() }), second.start({ area: area.tab() })])

	first.setItem("homeRows", { a: { title: "A", subtitle: null } })
	await first.flush()
	await settle()
	assert.deepEqual(second.getItem("homeRows"), { a: { title: "A", subtitle: null } })

	second.setItem("homeFriendsIsTwoLines", true)
	first.setItem("homeSections", { friends: {} })
	await first.flush()
	await settle()

	assert.equal(second.getItem("homeFriendsIsTwoLines"), true, "kept over the other tab's copy of the group")
	assert.deepEqual(second.getItem("homeSections"), { friends: {} })

	await second.flush()
	await settle()
	assert.deepEqual(Object.keys(area.data[recordKey("home")] ?? {}).toSorted(), [
		"homeFriendsIsTwoLines",
		"homeRows",
		"homeSections",
	])
	assert.equal(first.getItem("homeFriendsIsTwoLines"), true)
})

test("writes made before the values load are kept over what loads", async () => {
	const area = fakeArea({
		[recordKey("hiding")]: { dislikedPlaces: { value: ["1"] }, hiddenCreatorGames: { value: {} } },
		[SWEPT_AT_KEY]: Date.now(),
	})
	const store = createLocalStore()

	store.setItem("dislikedPlaces", ["2"])
	await store.start({ area: area.tab() })
	await store.flush()

	assert.deepEqual(store.getItem("dislikedPlaces"), ["2"])
	assert.deepEqual(store.getItem("hiddenCreatorGames"), {})
	assert.deepEqual(area.data[recordKey("hiding")], {
		dislikedPlaces: { value: ["2"] },
		hiddenCreatorGames: { value: {} },
	})
})

test("expired values are swept once a day", async () => {
	const now = Date.now()
	const stored = {
		[recordKey("groups")]: {
			"groupVisits-1": { value: 5, expires: now - 1 },
			"groupVisits-2": { value: 6, expires: now + 60e3 },
		},
	}

	const recent = fakeArea({ ...stored, [SWEPT_AT_KEY]: now - 60e3 })
	await createLocalStore().start({ area: recent.tab() })
	assert.equal(recent.writes.length, 0)

	const old = fakeArea({ ...stored, [SWEPT_AT_KEY]: now - 25 * 3600e3 })
	await createLocalStore().start({ area: old.tab() })
	assert.deepEqual(old.data[recordKey("groups")], { "groupVisits-2": { value: 6, expires: now + 60e3 } })
	assert.ok((old.data[SWEPT_AT_KEY] as number) >= now)
})

test("values older versions left in the site's storage move over once", async () => {
	const now = Date.now()
	const site = fakeSite({
		"ReBTRoblox:searchHistory": '[{"label":"a"}]',
		"ReBTRoblox:friendIds-5": `expires=${now + 60e3};[1,2]`,
		"ReBTRoblox:hasPlus-1": `expires=${now - 1};true`,
		"ReBTRoblox:cachedRobux": "123",
		"ReBTRoblox:homeNoFriends": "77",
		"ReBTRoblox:homeFriendsIsTwoLines": "true",
		"ReBTRoblox:hiddenCreatorGames": '{"user:1":[5,[10,11]]}',
		"ReBTRoblox:svSettings": '{"tabwidth":2}',
		"btr-sv-settings": '{"tabwidth":8}',
		"btrLayeredCache-old": "x",
		"ReBTRoblox:sweptAt": String(now),
		"ReBTRoblox:homeShowSecondRow": "true",
		"ReBTRoblox:noLongerUsed": "1",
		"ReBTRoblox:dislikedPlaces": "not json",
		"ReBTRoblox:pageSettings": "{}",
		"ReBTRoblox:heldSpace-blogfeed": `expires=${now + 60e3};200`,
		"roblox-own": "kept",
	})
	const area = fakeArea({
		[recordKey("spending")]: { spendingSide: { value: "revenue" } },
		[recordKey("viewer")]: {},
		[SWEPT_AT_KEY]: now,
	})
	const store = createLocalStore()
	await store.start({ area: area.tab(), site: site.site })

	assert.deepEqual(store.getItem("searchHistory"), [{ label: "a" }])
	assert.deepEqual(store.getItem("friendIds-5"), [1, 2])
	assert.equal(store.getItem("hasPlus-1"), null)
	assert.equal(store.getItem("cachedRobux"), 123)
	assert.equal(store.getItem("homeNoFriends"), 77)
	assert.equal(store.getItem("homeFriendsIsTwoLines"), true)
	assert.deepEqual(store.getItem("hiddenCreatorGames"), { "user:1": [5, [10, 11]] })
	assert.deepEqual(store.getItem("svSettings"), { tabwidth: 2 }, "the newer form wins")
	assert.equal(store.getItem("dislikedPlaces"), null)
	assert.equal(store.getItem("spendingSide"), "revenue")

	const friends = area.data[recordKey("friends")]
	assert.deepEqual(friends, { "friendIds-5": { value: [1, 2], expires: now + 60e3 } })
	assert.deepEqual([...site.map.keys()].toSorted(), [
		"ReBTRoblox:heldSpace-blogfeed",
		MOVED_KEY,
		"ReBTRoblox:pageSettings",
		"roblox-own",
	])

	// A later page load reads one marker and walks nothing.
	const walked = site.walked()
	const later = createLocalStore()
	await later.start({ area: area.tab(), site: site.site })
	assert.equal(site.walked(), walked)
	assert.equal(later.getItem("cachedRobux"), 123)
})

test("two tabs moving the old values at once agree, and newer values win", async () => {
	const now = Date.now()
	const site = fakeSite({
		"ReBTRoblox:dislikedPlaces": '["1"]',
		"ReBTRoblox:richLinks": `{"user:1":["Name","icon",${now}]}`,
	})
	const area = fakeArea({
		[recordKey("hiding")]: { dislikedPlaces: { value: ["9"] } },
		[SWEPT_AT_KEY]: now,
	})
	const first = createLocalStore()
	const second = createLocalStore()

	await Promise.all([
		first.start({ area: area.tab(), site: site.site }),
		second.start({ area: area.tab(), site: site.site }),
	])
	await settle()

	for (const store of [first, second]) {
		assert.deepEqual(store.getItem("dislikedPlaces"), ["9"])
		assert.deepEqual(store.getItem("richLinks"), { "user:1": ["Name", "icon", now] })
	}

	assert.deepEqual([...site.map.keys()], [MOVED_KEY])
})

test("after a failed load nothing is written over values it never read", async () => {
	const area = fakeArea({ [recordKey("hiding")]: { dislikedPlaces: { value: ["1"] } } })
	const site = fakeSite({ "ReBTRoblox:dislikedPlaces": '["2"]' })
	const store = createLocalStore()
	const failing = { ...area.tab(), get: () => Promise.reject(new Error("no")) }
	const warn = console.warn
	console.warn = () => {}

	try {
		await store.start({ area: failing, site: site.site })
	} finally {
		console.warn = warn
	}

	store.setItem("hiddenCreatorGames", {})
	await store.flush()

	assert.ok(store.isReady)
	assert.deepEqual(store.getItem("hiddenCreatorGames"), {})
	assert.equal(area.writes.length, 0)
	assert.ok(site.map.has("ReBTRoblox:dislikedPlaces"), "kept for the next page load")
})

test("the old format's expiry is read as before", () => {
	assert.deepEqual(decodeSiteValue("expires=200;[1]", 100), { value: [1], expires: 200 })
	assert.equal(decodeSiteValue("expires=200;[1]", 300), null)
	assert.equal(decodeSiteValue("expires=x;[1]", 100), null)
	assert.deepEqual(decodeSiteValue("5", 100), { value: 5 })
	assert.equal(decodeSiteValue("{", 100), null)
	assert.equal(decodeSiteValue(null, 100), null)
})

test("the page world reaches only its own keys, with checked values", () => {
	assert.ok(isPageReadable("dislikedPlaces"))
	assert.ok(!isPageWritable("dislikedPlaces"))
	assert.ok(isPageWritable("cachedRobux"))
	assert.ok(!isPageReadable("fastsearchCache"))
	assert.ok(!isPageReadable("searchHistory"))
	assert.ok(!isPageReadable("__proto__"))

	assert.equal(readLocal("cachedRobux", -1), null)
	assert.equal(readLocal("homeNoFriends", "12"), null)
	assert.deepEqual(readLocal("shortChats", { a: "1", b: 2 }), { a: "1" })
	assert.deepEqual(
		readLocal("bookmarkStats", { 1: { playerCount: 1, totalUpVotes: 2, totalDownVotes: 3 } }),
		{
			1: { playerCount: 1, totalUpVotes: 2, totalDownVotes: 3 },
		},
	)
})

test("private windows keep values in the site's storage, in the old format", async () => {
	const now = Date.now()
	const { map, site } = fakeSite({
		"ReBTRoblox:dislikedPlaces": '["4"]',
		"ReBTRoblox:groupVisits-1": `expires=${now - 1};3`,
		"ReBTRoblox:pageSettings": "{}",
	})
	const area = fakeArea({ [recordKey("hiding")]: { dislikedPlaces: { value: ["9"] } } })
	const reads: unknown[] = []
	const store = chooseLocalStore(true, () => site)

	await store.start({
		area: { ...area.tab(), get: async (keys) => (reads.push(keys), {}) },
		site,
	})
	assert.ok(store.isReady)
	assert.deepEqual(store.getItem("dislikedPlaces"), ["4"])
	assert.equal(store.getItem("groupVisits-1"), null)
	assert.ok(!map.has("ReBTRoblox:groupVisits-1"), "expired values go as they are read")

	store.setItem("searchHistory", [{ label: "a" }])
	store.setItem("groupVisits-2", 6, { expires: now + 60e3 })
	store.setItem("hasPlus-3", true)
	store.removeItem("dislikedPlaces")
	await store.flush()

	assert.equal(map.get("ReBTRoblox:searchHistory"), '[{"label":"a"}]')
	assert.equal(map.get("ReBTRoblox:groupVisits-2"), `expires=${now + 60e3};6`)
	assert.equal(store.getItem("groupVisits-2"), 6)
	assert.ok(!map.has("ReBTRoblox:dislikedPlaces"))
	assert.deepEqual(store.keysOf("groupVisits-"), ["groupVisits-2"])
	assert.deepEqual(store.keysOf("hasPlus-"), ["hasPlus-3"])

	assert.deepEqual(reads, [], "nothing read from extension storage")
	assert.equal(area.writes.length, 0, "nothing written to extension storage")
	assert.ok(!map.has(MOVED_KEY), "no move")
	assert.ok(map.has("ReBTRoblox:pageSettings"))
})

test("regular windows use extension storage", async () => {
	const { map, site } = fakeSite({})
	const area = fakeArea({ [SWEPT_AT_KEY]: Date.now() })
	const store = chooseLocalStore(false, () => site)

	await store.start({ area: area.tab(), site })
	store.setItem("searchHistory", [{ label: "a" }])
	await store.flush()

	assert.deepEqual(area.data[recordKey("search")], { searchHistory: { value: [{ label: "a" }] } })
	assert.ok(!map.has("ReBTRoblox:searchHistory"))
})

test("a private window is told by chrome.extension.inIncognitoContext", () => {
	const extension = chrome.extension

	try {
		assert.equal(inPrivateWindow(), false)
		Object.defineProperty(extension, "inIncognitoContext", { value: true, configurable: true })
		assert.equal(inPrivateWindow(), true)
		Object.defineProperty(extension, "inIncognitoContext", { value: false, configurable: true })
		assert.equal(inPrivateWindow(), false)
	} finally {
		Reflect.deleteProperty(extension, "inIncognitoContext")
	}
})
