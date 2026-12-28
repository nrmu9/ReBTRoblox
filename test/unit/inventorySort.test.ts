import { test } from "node:test"
import assert from "node:assert/strict"
import { endpointOf, loadEndpoints, type EndpointName, type ParamsOf } from "@/api"
import { endpointRequest } from "@/api/endpoint"
import { withQuery } from "@/api/request"
import { readPage, withId } from "@/api/check"
import {
	answerKeys,
	formatObtained,
	inListOrder,
	isItemSort,
	itemKey,
	itemName,
	itemsPageOf,
	listKey,
	needsWholeList,
	parseListUrl,
	recasedHash,
	sortWholeList,
	withSortOrder,
} from "@/features/inventory/sortOrder"
import { toUserId } from "@/api/ids"

await loadEndpoints()

const urlOf = <N extends EndpointName>(name: N, params: ParamsOf<N>): string => {
	const request = endpointRequest(name, endpointOf(name) as never, params)
	return withQuery(request.url, request.query)
}

test("both pages are found, with or without a user id or locale", () => {
	assert.equal(itemsPageOf("/users/261/inventory"), "inventory")
	assert.equal(itemsPageOf("/users/inventory/"), "inventory")
	assert.equal(itemsPageOf("/de/users/261/favorites"), "favorites")
	assert.equal(itemsPageOf("/users/261/profile"), null)
	assert.equal(itemsPageOf("/users/261/inventory/extra"), null)
})

test("Roblox's list requests are read, and others ignored", () => {
	assert.deepEqual(
		parseListUrl(
			"https://inventory.roblox.com/v2/users/261/inventory/8?limit=100&cursor=abc&sortOrder=Desc",
		),
		{ kind: "assets", userId: 261, typeId: 8, cursor: "abc" },
	)
	assert.deepEqual(parseListUrl("https://badges.roblox.com/v1/users/5/badges?limit=100"), {
		kind: "badges",
		userId: 5,
		typeId: null,
		cursor: "",
	})
	assert.equal(parseListUrl("https://catalog.roblox.com/v1/users/5/bundles/2")?.typeId, 2)
	assert.equal(parseListUrl("https://catalog.roblox.com/v1/users/5/bundles")?.kind, "bundles")
	assert.equal(
		parseListUrl("https://catalog.roblox.com/v1/favorites/users/5/favorites/8/assets?cursor=")?.kind,
		"favoriteAssets",
	)
	assert.equal(
		parseListUrl("https://catalog.roblox.com/v1/favorites/users/5/favorites/1/bundles")?.kind,
		"favoriteBundles",
	)
	assert.equal(parseListUrl("https://games.roblox.com/v2/users/5/favorite/games")?.kind, "favoriteGames")
	assert.equal(parseListUrl("/v2/users/5/inventory/8", "https://www.roblox.com/"), null)
	assert.equal(parseListUrl("https://inventory.roblox.com/v2/users/0/inventory/8"), null)
	assert.equal(parseListUrl("https://badges.roblox.com/v1/users/5/badges/awarded-dates"), null)
	assert.equal(parseListUrl("not a url"), null)
})

test("favorite bundles come under other names than every other list", () => {
	const favorites = [{ id: 3, name: "Knight" }]
	const json: unknown = { favorites, moreFavorites: true, nextCursor: "x" }

	assert.deepEqual(readPage(json, withId("id"), answerKeys("favoriteBundles")), {
		items: favorites,
		next: "x",
	})
	assert.deepEqual(endpointOf("catalog.favoriteBundles").parse(json as never), {
		items: favorites,
		next: "x",
	})
	assert.deepEqual(answerKeys("bundles"), { items: "data", next: "nextPageCursor" })
})

test("each list and type has its own key, whatever the cursor", () => {
	const first = parseListUrl("https://inventory.roblox.com/v2/users/1/inventory/8?cursor=a")
	const second = parseListUrl("https://inventory.roblox.com/v2/users/1/inventory/8?cursor=b")
	const other = parseListUrl("https://inventory.roblox.com/v2/users/1/inventory/41")
	assert.ok(first && second && other)
	assert.equal(listKey(first), listKey(second))
	assert.equal(listKey(first) === listKey(other), false)
})

test("only name sorts, and oldest on favorites, need the whole list", () => {
	assert.equal(needsWholeList("newest", "assets"), false)
	assert.equal(needsWholeList("oldest", "assets"), false)
	assert.equal(needsWholeList("oldest", "badges"), false)
	assert.equal(needsWholeList("oldest", "favoriteAssets"), true)
	assert.equal(needsWholeList("oldest", "favoriteGames"), true)
	assert.equal(needsWholeList("nameAsc", "assets"), true)
	assert.equal(needsWholeList("nameDesc", "badges"), true)
})

test("oldest asks Roblox for ascending order where the list allows it", () => {
	const url = "https://inventory.roblox.com/v2/users/1/inventory/8?limit=100&cursor=&sortOrder=Desc"
	assert.equal(new URL(withSortOrder(url, "assets", "oldest")).searchParams.get("sortOrder"), "Asc")
	assert.equal(withSortOrder(url, "assets", "newest"), url)
	assert.equal(withSortOrder(url, "assets", "nameAsc"), url)

	const favorites = "https://catalog.roblox.com/v1/favorites/users/1/favorites/8/assets?limit=100"
	assert.equal(withSortOrder(favorites, "favoriteAssets", "oldest"), favorites)
})

test("items are keyed by their copy, and named by whichever name their list gives", () => {
	assert.equal(itemKey({ userAssetId: 9, assetId: 3 }), "9")
	assert.equal(itemKey({ id: 4 }), "4")
	assert.equal(itemKey({ name: "none" }), null)
	assert.equal(itemKey(null), null)
	assert.equal(itemName({ assetName: "Hat", name: "x" }), "Hat")
	assert.equal(itemName({ displayName: "Badge", name: "x" }), "Badge")
	assert.equal(itemName({ name: "Bundle" }), "Bundle")
	assert.equal(itemName({}), "")
})

const names = (list: readonly { name: string }[]) => list.map((item) => item.name)

test("a whole list is put in the order picked, leaving the one given alone", () => {
	const list = [{ name: "b10" }, { name: "B2" }, { name: "a" }, { name: "c" }]

	assert.deepEqual(names(sortWholeList(list, "newest")), ["b10", "B2", "a", "c"])
	assert.deepEqual(names(sortWholeList(list, "oldest")), ["c", "a", "B2", "b10"])
	// Numbers in names count up, and case doesn't matter.
	assert.deepEqual(names(sortWholeList(list, "nameAsc")), ["a", "B2", "b10", "c"])
	assert.deepEqual(names(sortWholeList(list, "nameDesc")), ["c", "b10", "B2", "a"])
	assert.deepEqual(names(list), ["b10", "B2", "a", "c"])
})

test("a shuffled page goes back in its list's order, and an ordered one is kept as is", () => {
	const ranks = new Map([
		["1", 0],
		["2", 1],
		["3", 2],
	])
	const ordered = [{ id: 1 }, { id: 2 }, { id: 3 }]
	const shuffled = [{ id: 3 }, { id: 1 }, { id: 9 }, { id: 2 }]

	assert.equal(inListOrder(ordered, ranks), ordered)
	// Items the list never sent go last.
	assert.deepEqual(
		inListOrder(shuffled, ranks).map((item) => item.id),
		[1, 2, 3, 9],
	)
	assert.deepEqual(
		shuffled.map((item) => item.id),
		[3, 1, 9, 2],
	)
})

test("the obtained date is short, and its tooltip follows the clock setting", () => {
	const iso = new Date(2026, 11, 6, 15, 42).toISOString()

	assert.deepEqual(formatObtained(iso, "h:mm A"), {
		text: "Dec 6, 2026",
		title: "Obtained Dec 6, 2026, 3:42 PM",
	})
	assert.equal(formatObtained(iso, "HH:mm")?.title, "Obtained Dec 6, 2026, 15:42")
	assert.equal(formatObtained("", "HH:mm"), null)
	assert.equal(formatObtained("yesterday", "HH:mm"), null)
})

test("the hash changes only in case, back and forth", () => {
	assert.equal(recasedHash("#!/accessories/head"), "#!/accessories/Head")
	assert.equal(recasedHash("#!/accessories/Head"), "#!/accessories/head")
	assert.equal(recasedHash("#!/badges"), "#!/Badges")
	assert.equal(
		recasedHash("#!/classic-clothing/Classic%20T-Shirts"),
		"#!/classic-clothing/classic%20t-shirts",
	)
	assert.equal(recasedHash("#!/123"), null)
	assert.equal(recasedHash(""), null)
	assert.equal(recasedHash("#top"), null)
})

test("saved sorts are checked", () => {
	assert.equal(isItemSort("nameAsc"), true)
	assert.equal(isItemSort("rarest"), false)
	assert.equal(isItemSort(1), false)
})

test("the new list endpoints ask what Roblox's pages ask", () => {
	assert.equal(
		urlOf("inventory.ofType", { userId: toUserId(1), assetTypeId: 8, limit: 100 }),
		"https://inventory.roblox.com/v2/users/1/inventory/8?limit=100&cursor=&sortOrder=Desc",
	)
	assert.equal(
		urlOf("catalog.userBundlesOfType", { userId: toUserId(1), bundleType: 2, limit: 100, cursor: "x" }),
		"https://catalog.roblox.com/v1/users/1/bundles/2?sortOrder=Desc&limit=100&cursor=x",
	)
	assert.equal(
		urlOf("catalog.favoriteBundles", { userId: toUserId(1), bundleType: 1, limit: 100 }),
		"https://catalog.roblox.com/v1/favorites/users/1/favorites/1/bundles?limit=100&cursor=",
	)
})
