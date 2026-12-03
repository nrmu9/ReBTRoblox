import { test } from "node:test"
import assert from "node:assert/strict"
import {
	AnswerCache,
	addToHistory,
	friendsBefore,
	itemPrice,
	matchFriends,
	parseHistory,
	personQuery,
	splitMatch,
	type Friend,
	type HistoryEntry,
} from "@/features/search/match"

const friend = (id: number, name: string, displayName = name): Friend => ({ id, name, displayName })

const FRIENDS = [
	friend(1, "Roblox"),
	friend(2, "builderman", "Builderman"),
	friend(3, "xX_Robber_Xx", "Rob"),
	friend(4, "shedletsky", "Telamon"),
	friend(5, "robotics_fan", "Tinker"),
	friend(6, "the_rob", "Someone"),
]

const ids = (query: string, limit = 10) => matchFriends(FRIENDS, query, limit).map((m) => m.friend.id)

test("a whole name comes first, then names starting with the text, then words, then the rest", () => {
	assert.deepEqual(ids("rob"), [3, 1, 5, 6])
})

test("display names and usernames both match, and say which one did", () => {
	const [byName] = matchFriends(FRIENDS, "shed", 5)
	assert.equal(byName?.friend.id, 4)
	assert.equal(byName?.field, "name")

	const [byDisplay] = matchFriends(FRIENDS, "tela", 5)
	assert.equal(byDisplay?.field, "displayName")
	assert.equal(byDisplay?.start, 0)
})

test("matching ignores case and surrounding spaces, and an empty search matches no one", () => {
	assert.deepEqual(ids("  BUILDER "), [2])
	assert.deepEqual(ids("   "), [])
})

test("a friend with exactly the typed username comes before friends using it as a display name", () => {
	const list = [1, 2, 3, 4].map((id) => friend(id, `fan${id}`, "Merely"))
	list.push(friend(5, "merely", "A much longer display name"))
	assert.equal(matchFriends(list, "Merely", 4)[0]?.friend.id, 5)
})

test("an @ means usernames only", () => {
	assert.deepEqual(personQuery("@Telamon"), { name: "Telamon", usernameOnly: true, isUsername: true })
	assert.deepEqual(
		matchFriends(FRIENDS, "telamon", 5, true).map((m) => m.friend.id),
		[],
	)
	assert.equal(matchFriends(FRIENDS, "shed", 5, true)[0]?.friend.id, 4)
})

test("old usernames with spaces or several underscores are looked up too", () => {
	for (const name of ["John Doe", "x_X_x", "_name", "Roblox"]) {
		assert.ok(personQuery(name).isUsername, name)
	}
	for (const name of ["", "@", "a", "name!", "two  spaces", "a".repeat(21)]) {
		assert.ok(!personQuery(name).isUsername, name)
	}
})

test("the exact user goes after friends whose names start with the text, and first with an @", () => {
	const matches = matchFriends(FRIENDS, "rob", 10)
	assert.equal(friendsBefore(matches, personQuery("rob")), 3)
	assert.equal(friendsBefore(matches, personQuery("@rob")), 0)
})

test("only as many friends as asked for", () => {
	assert.deepEqual(ids("r", 2).length, 2)
})

test("the typed part is split out for bold, keeping the name's own case", () => {
	assert.deepEqual(splitMatch("Builderman", "DER"), ["Buil", "der", "man"])
	assert.deepEqual(splitMatch("Builderman", "xyz"), ["Builderman", "", ""])
	assert.deepEqual(splitMatch("Builderman", ""), ["Builderman", "", ""])
})

test("item prices read like the Marketplace card", () => {
	assert.equal(itemPrice({ price: 90, lowestPrice: 90 }), 90)
	assert.equal(itemPrice({ price: 0 }), "Free")
	assert.equal(
		itemPrice({ price: 0, isOffSale: true, hasResellers: true, lowestResalePrice: 331333 }),
		331333,
	)
	assert.equal(itemPrice({ price: 50, isOffSale: true }), "Off sale")
	assert.equal(itemPrice({ priceStatus: "Off Sale" }), "Off sale")
	assert.equal(itemPrice({}), "Off sale")
})

const text = (label: string, url = `https://www.roblox.com/discover/?keyword=${label}`): HistoryEntry => ({
	kind: "text",
	label,
	url,
})

test("a search done again moves to the front instead of repeating", () => {
	const list = [text("a"), text("b"), text("c")]
	assert.deepEqual(
		addToHistory(list, text("B"), 8).map((e) => e.label),
		["B", "a", "c"],
	)
})

test("the same words searched somewhere else are kept apart", () => {
	const list = [text("a", "https://www.roblox.com/catalog?keyword=a")]
	assert.equal(addToHistory(list, text("a"), 8).length, 2)
})

test("people, games and items repeat by their page, not their name", () => {
	const game: HistoryEntry = { kind: "game", label: "Old name", url: "https://www.roblox.com/games/1/x" }
	const renamed: HistoryEntry = { ...game, label: "New name" }
	assert.deepEqual(addToHistory([game], renamed, 8), [renamed])
})

test("history keeps only the newest entries", () => {
	const list = Array.from({ length: 8 }, (_, i) => text(String(i)))
	const next = addToHistory(list, text("new"), 8)
	assert.equal(next.length, 8)
	assert.equal(next[0]?.label, "new")
	assert.equal(next[7]?.label, "6")
})

test("stored history drops anything malformed or pointing off Roblox", () => {
	const parsed = parseHistory(
		[
			{
				kind: "game",
				label: "Ok",
				url: "https://www.roblox.com/games/1/x",
				thumb: "https://tr.rbxcdn.com/a/150/150/Image/Webp",
			},
			{
				kind: "user",
				label: "Bad thumb",
				url: "https://www.roblox.com/users/1/profile",
				thumb: "https://evil.example/x.png",
			},
			{
				kind: "text",
				label: "Bad icon",
				url: "https://www.roblox.com/discover/?keyword=x",
				icon: 'icon x" onload',
			},
			{ kind: "text", label: "Off site", url: "https://evil.example/" },
			{ kind: "text", label: "Script", url: "javascript:alert(1)" },
			{ kind: "weird", label: "Kind", url: "https://www.roblox.com/" },
			{ kind: "text", label: "  ", url: "https://www.roblox.com/" },
			"nope",
		],
		8,
	)

	assert.deepEqual(parsed, [
		{
			kind: "game",
			label: "Ok",
			url: "https://www.roblox.com/games/1/x",
			thumb: "https://tr.rbxcdn.com/a/150/150/Image/Webp",
		},
		{ kind: "user", label: "Bad thumb", url: "https://www.roblox.com/users/1/profile" },
		{ kind: "text", label: "Bad icon", url: "https://www.roblox.com/discover/?keyword=x" },
	])
	assert.deepEqual(parseHistory("nope", 8), [])
})

test("the answer cache forgets the least recently used text first", () => {
	const cache = new AnswerCache<number>(2)
	cache.set("a", 1)
	cache.set("b", 2)
	cache.get("a")
	cache.set("c", 3)

	assert.equal(cache.get("a"), 1)
	assert.equal(cache.get("b"), undefined)
	assert.equal(cache.get("c"), 3)
})
