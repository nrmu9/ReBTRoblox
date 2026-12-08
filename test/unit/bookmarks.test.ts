import { test } from "node:test"
import assert from "node:assert/strict"
import {
	BOOKMARK_LISTS,
	bookmarkAction,
	canAddTo,
	createList,
	defaultList,
	deleteList,
	listsHolding,
	MOST_BOOKMARKS,
	MOST_LISTS,
	moveBookmark,
	orderLists,
	parseBookmarkLists,
	renameList,
	setBookmarked,
	toggleBookmark,
	type Bookmark,
	type BookmarkList,
} from "@/features/bookmarks/list"
import { addBookmarkRows } from "@/features/bookmarks/homeSorts"
import {
	BOOKMARKS_TOPIC_ID,
	listIdOfRowKey,
	listIdOfTopic,
	rowKeyOf,
	topicIdOf,
	withBookmarkRows,
} from "@/features/bookmarks/rowKeys"
import { field, isId } from "@/api/check"
import { encodeJson } from "@/platform/settings/json"

const game = (universeId: number, name = `Game ${universeId}`): Bookmark => ({
	universeId,
	rootPlaceId: universeId * 10,
	name,
})

const list = (id: number, name: string, ...ids: number[]): BookmarkList => ({
	id,
	name,
	games: ids.map((universeId) => game(universeId)),
})

const idsIn = (lists: readonly BookmarkList[]) => lists.map((entry) => entry.games.map((g) => g.universeId))

/** How 5.1.2 and older read the setting, kept to check they still can. */
const olderBuildReads = (value: string): number[] => {
	const seen = new Set<number>()

	const list: unknown = JSON.parse(value || "[]")

	for (const entry of Array.isArray(list) ? list.slice(0, 200) : []) {
		const [universeId, rootPlaceId] = Array.isArray(entry) ? entry : []

		if (isId(universeId) && isId(rootPlaceId)) {
			seen.add(universeId)
		}
	}

	return [...seen]
}

// Stored format

test("the single list older builds saved reads as the first list, Bookmarks", () => {
	const old = '[[1,10,"A"],[2,20,"B"]]'
	assert.deepEqual(parseBookmarkLists(old), [
		{
			id: 1,
			name: "Bookmarks",
			games: [
				{ universeId: 1, rootPlaceId: 10, name: "A" },
				{ universeId: 2, rootPlaceId: 20, name: "B" },
			],
		},
	])
})

test("a lone Bookmarks list is stored exactly as older builds stored it, so nothing needs rewriting", () => {
	const old = '[[1,10,"A"],[2,20,"B"]]'
	assert.equal(encodeJson(BOOKMARK_LISTS, parseBookmarkLists(old)), old)
})

test("reading and storing again changes nothing", () => {
	for (const value of [
		"",
		'[[1,10,"A"]]',
		'[["Racing",2],[3,30,"C"],["Bookmarks",1],[1,10,"A"]]',
		'[["Saved",1],[1,10,"A"],["Later",4]]',
		'[[1,10,"A"],["Racing",2],[3,30,"C"]]',
	]) {
		const once = encodeJson(BOOKMARK_LISTS, parseBookmarkLists(value))
		assert.equal(encodeJson(BOOKMARK_LISTS, parseBookmarkLists(once)), once, value)
	}
})

test("no bookmarks is stored as the empty default", () => {
	assert.equal(encodeJson(BOOKMARK_LISTS, [defaultList()]), "")
	assert.deepEqual(parseBookmarkLists(""), [defaultList()])
})

test("several lists keep their names, ids, order and games", () => {
	const lists = [list(1, "Bookmarks", 1, 2), list(3, "Racing", 5), list(2, "Later")]
	const stored = encodeJson(BOOKMARK_LISTS, lists)
	assert.equal(stored, '[[1,10,"Game 1"],[2,20,"Game 2"],["Racing",3],[5,50,"Game 5"],["Later",2]]')
	assert.deepEqual(parseBookmarkLists(stored), lists)
})

test("a renamed or moved first list writes its name", () => {
	const renamed = [list(1, "Saved", 1)]
	assert.equal(encodeJson(BOOKMARK_LISTS, renamed), '[["Saved",1],[1,10,"Game 1"]]')
	assert.deepEqual(parseBookmarkLists(encodeJson(BOOKMARK_LISTS, renamed)), renamed)

	const moved = [list(2, "Racing", 3), list(1, "Bookmarks", 1)]
	assert.deepEqual(parseBookmarkLists(encodeJson(BOOKMARK_LISTS, moved)), moved)
})

test("older builds still see every game in every list", () => {
	const stored = encodeJson(BOOKMARK_LISTS, [
		list(2, "Racing", 3),
		list(1, "Bookmarks", 1, 3),
		list(4, "Empty"),
	])
	assert.deepEqual(olderBuildReads(stored), [3, 1])
})

test("broken or strange settings give an empty or cleaned list", () => {
	assert.deepEqual(parseBookmarkLists("not json"), [defaultList()])
	assert.deepEqual(parseBookmarkLists('{"a":1}'), [defaultList()])
	assert.deepEqual(
		idsIn(parseBookmarkLists('[[1,10,"A"],[0,5,"bad"],[2,"x","bad"],[1,10,"again"],[3,30]]')),
		[[1, 3]],
	)
	assert.equal(parseBookmarkLists("[[3,30]]")[0]!.games[0]!.name, "")
})

test("a list header that can't be read drops its games, and a repeated one adds to the same list", () => {
	const lists = parseBookmarkLists('[["Bad",0],[1,10,"A"],["Racing",2],[2,20,"B"],["Again",2],[3,30,"C"]]')
	assert.deepEqual(
		lists.map((entry) => [entry.id, entry.name]),
		[[2, "Racing"]],
	)
	assert.deepEqual(idsIn(lists), [[2, 3]])
})

test("reading stops at the limits", () => {
	const many = Array.from({ length: MOST_LISTS + 5 }, (_, i) => [`List ${i}`, i + 1])
	assert.equal(parseBookmarkLists(JSON.stringify(many)).length, MOST_LISTS)

	const games = Array.from({ length: MOST_BOOKMARKS + 5 }, (_, i) => [i + 1, i + 1, ""])
	assert.equal(parseBookmarkLists(JSON.stringify(games))[0]!.games.length, MOST_BOOKMARKS)
})

// Changing lists

test("toggling adds to the front of the first list and takes out what is there", () => {
	const lists = [list(2, "Racing", 7), list(1, "Bookmarks", 1)]
	const added = toggleBookmark(lists, game(2))
	assert.deepEqual(idsIn(added), [[2, 7], [1]])
	assert.deepEqual(idsIn(toggleBookmark(added, game(7))), [[2], [1]])
})

test("a game can be in several lists, and leaves one without leaving the others", () => {
	let lists = [list(1, "Bookmarks"), list(2, "Racing")]
	lists = setBookmarked(lists, 1, game(5), true)
	lists = setBookmarked(lists, 2, game(5), true)
	assert.deepEqual(
		listsHolding(lists, 5).map((entry) => entry.id),
		[1, 2],
	)
	lists = setBookmarked(lists, 1, game(5), false)
	assert.deepEqual(idsIn(lists), [[], [5]])
})

test("adding a game a list already has leaves it where it is", () => {
	const lists = [list(1, "Bookmarks", 1, 2)]
	assert.deepEqual(idsIn(setBookmarked(lists, 1, game(2), true)), [[1, 2]])
})

test("when every bookmark is used, a list makes room by dropping its oldest, and an empty one can't add", () => {
	const full = [
		{ ...list(1, "Bookmarks"), games: Array.from({ length: MOST_BOOKMARKS }, (_, i) => game(i + 1)) },
		list(2, "Empty"),
	]
	const next = toggleBookmark(full, game(9999))
	assert.equal(next[0]!.games.length, MOST_BOOKMARKS)
	assert.equal(next[0]!.games[0]!.universeId, 9999)
	assert.equal(next[0]!.games.at(-1)!.universeId, MOST_BOOKMARKS - 1)

	assert.equal(canAddTo(full, 1), true)
	assert.equal(canAddTo(full, 2), false)
	assert.deepEqual(setBookmarked(full, 2, game(9999), true)[1]!.games, [])
})

test("new lists take the next id, a name, and stop at the limit", () => {
	const made = createList([list(1, "Bookmarks"), list(4, "Racing")], "  Later   on ")
	assert.equal(made?.id, 5)
	assert.equal(made?.lists.at(-1)?.name, "Later on")

	assert.equal(createList([defaultList()], "   "), null)

	const many = Array.from({ length: MOST_LISTS }, (_, i) => list(i + 1, `List ${i}`))
	assert.equal(createList(many, "One more"), null)
})

test("ids past the last one go back to a free one", () => {
	const made = createList([list(1, "Bookmarks"), list(999, "Last")], "New")
	assert.equal(made?.id, 2)
})

test("renaming keeps the id, and a blank name is ignored", () => {
	const lists = [list(1, "Bookmarks"), list(2, "Racing")]
	assert.deepEqual(
		renameList(lists, 2, "Fast").map((entry) => [entry.id, entry.name]),
		[
			[1, "Bookmarks"],
			[2, "Fast"],
		],
	)
	assert.deepEqual(renameList(lists, 2, "  "), lists)
})

test("deleting leaves the rest, and deleting the last list leaves an empty Bookmarks", () => {
	assert.deepEqual(
		deleteList([list(1, "Bookmarks", 1), list(2, "Racing", 2)], 1).map((entry) => entry.id),
		[2],
	)
	assert.deepEqual(deleteList([list(3, "Racing", 2)], 3), [defaultList()])
})

test("reordering follows the ids given, with any left out kept after", () => {
	const lists = [list(1, "A"), list(2, "B"), list(3, "C")]
	assert.deepEqual(
		orderLists(lists, [3, 1]).map((entry) => entry.id),
		[3, 1, 2],
	)
})

test("moving a game takes it out of one list and puts it first in another", () => {
	const lists = [list(1, "Bookmarks", 1, 2), list(2, "Racing", 3)]
	assert.deepEqual(idsIn(moveBookmark(lists, 1, 2, 2)), [[1], [2, 3]])
	assert.deepEqual(idsIn(moveBookmark([list(1, "A", 1), list(2, "B", 1)], 1, 2, 1)), [[], [1]])
	assert.deepEqual(idsIn(moveBookmark(lists, 1, 9, 2)), idsIn(lists))
})

test("a click adds to the first list, removes with one list, and asks which with several", () => {
	assert.equal(bookmarkAction(["Bookmarks"], []).action, "add")
	assert.equal(bookmarkAction(["Bookmarks"], ["Bookmarks"]).action, "remove")
	assert.equal(bookmarkAction(["Bookmarks", "Racing"], []).title, "Add to your Bookmarks row on Home")
	assert.deepEqual(bookmarkAction(["Bookmarks", "Racing"], ["Racing"]), {
		action: "pick",
		title: "In Racing. Click to change lists",
	})
})

// Row keys

test("the first list keeps the old Bookmarks row's key, so its place and hidden state carry over", () => {
	assert.equal(topicIdOf(1), BOOKMARKS_TOPIC_ID)
	assert.equal(rowKeyOf(1), "1970000001")
	assert.equal(rowKeyOf(7), "1970000007")
})

test("row keys lead back to their list, and Roblox's own rows lead nowhere", () => {
	assert.equal(listIdOfTopic(topicIdOf(12)), 12)
	assert.equal(listIdOfRowKey(rowKeyOf(999)), 999)
	assert.equal(listIdOfRowKey("100000003"), null)
	assert.equal(listIdOfRowKey(String(BOOKMARKS_TOPIC_ID - 1)), null)
	assert.equal(listIdOfRowKey(String(BOOKMARKS_TOPIC_ID + 999)), null)
	assert.equal(listIdOfRowKey("1970000001.5"), null)
})

test("the Home rows settings show current list names, drop gone lists and add new ones by the others", () => {
	const known: [string, { title: string; subtitle: unknown }][] = [
		["100000003", { title: "Continue", subtitle: null }],
		["1970000001", { title: "Bookmarks", subtitle: null }],
		["1970000004", { title: "Deleted", subtitle: null }],
		["100000000", { title: "Recommended", subtitle: "For you" }],
	]
	const lists = [list(1, "Saved", 1), list(2, "Racing", 2), list(3, "Empty")]

	assert.deepEqual(
		withBookmarkRows(known, lists).map(([key, row]) => [key, row.title]),
		[
			["100000003", "Continue"],
			["1970000001", "Saved"],
			["1970000002", "Racing"],
			["100000000", "Recommended"],
		],
	)
})

test("lists Home hasn't shown yet go after Continue", () => {
	const known: [string, { title: string; subtitle: unknown }][] = [
		["600000000", { title: "Friends", subtitle: null }],
		["100000003", { title: "Continue", subtitle: null }],
		["100000000", { title: "Recommended", subtitle: null }],
	]
	assert.deepEqual(
		withBookmarkRows(known, [list(1, "Bookmarks", 1)]).map(([key]) => key),
		["600000000", "100000003", "1970000001", "100000000"],
	)
})

// Home's answer

const homeAnswer = () => ({
	pageType: "Home",
	sorts: [
		{ topicId: 600000000, recommendationList: [] },
		{ topicId: 100000000, recommendationList: [] },
		{ topicId: 100000003, recommendationList: [] },
		{ topicId: 100000008, recommendationList: [] },
	],
	contentMetadata: { Game: { 2: { universeId: 2, name: "Roblox's own copy" } } },
})

const listIn = (json: unknown, key: string): unknown[] => {
	const list = field(json, key)
	return Array.isArray(list) ? list : []
}

const sortsOf = (json: unknown) => listIn(json, "sorts")

const gameOf = (json: unknown, id: number) => field(json, "contentMetadata", "Game", String(id))

test("each list with games is a row right after Continue, in the lists' order, with Roblox's game details kept", () => {
	const json = homeAnswer()
	const stats = new Map([[1, { name: "Fresh name", playerCount: 5, totalUpVotes: 9, totalDownVotes: 1 }]])
	const lists = [
		{ id: 1, name: "Bookmarks", games: [game(1, "Old name"), game(2)] },
		list(3, "Empty"),
		list(2, "Racing", 4),
	]

	assert.equal(addBookmarkRows(json, lists, stats), true)
	assert.deepEqual(
		sortsOf(json).map((sort) => field(sort, "topicId")),
		[600000000, 100000000, 100000003, BOOKMARKS_TOPIC_ID, BOOKMARKS_TOPIC_ID + 1, 100000008],
	)
	assert.deepEqual(
		sortsOf(json)
			.slice(3, 5)
			.map((sort) => field(sort, "topic")),
		["Bookmarks", "Racing"],
	)
	assert.deepEqual(
		listIn(sortsOf(json)[3], "recommendationList").map((item) => field(item, "contentId")),
		[1, 2],
	)
	assert.equal(field(gameOf(json, 1), "name"), "Fresh name")
	assert.equal(field(gameOf(json, 1), "playerCount"), 5)
	assert.equal(field(gameOf(json, 2), "name"), "Roblox's own copy")
	assert.equal(field(gameOf(json, 4), "rootPlaceId"), 40)
})

test("without fresh numbers the saved name is used", () => {
	const json = homeAnswer()
	addBookmarkRows(json, [{ id: 1, name: "Bookmarks", games: [game(7, "Saved")] }], new Map())
	assert.equal(field(gameOf(json, 7), "name"), "Saved")
	assert.equal(field(gameOf(json, 7), "rootPlaceId"), 70)
})

test("no rows without bookmarks, and never twice", () => {
	const json = homeAnswer()
	assert.equal(addBookmarkRows(json, [defaultList()], new Map()), false)
	assert.equal(json.sorts.length, 4)
	addBookmarkRows(json, [list(1, "Bookmarks", 1)], new Map())
	assert.equal(addBookmarkRows(json, [list(1, "Bookmarks", 1)], new Map()), false)
	assert.equal(json.sorts.length, 5)
})

test("without Continue the rows follow the first row", () => {
	const json: { sorts: unknown[] } = { sorts: [{ topicId: 600000000 }, { topicId: 100000000 }] }
	addBookmarkRows(json, [list(1, "Bookmarks", 1)], new Map())
	assert.equal(field(json.sorts[1], "topicId"), BOOKMARKS_TOPIC_ID)
})
