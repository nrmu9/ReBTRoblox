import { test } from "node:test"
import assert from "node:assert/strict"
import {
	addBookmarkRow,
	BOOKMARKS_TOPIC_ID,
	MOST_BOOKMARKS,
	parseBookmarks,
	serializeBookmarks,
	toggleBookmark,
	type Bookmark,
} from "@/features/bookmarks/list"

const game = (universeId: number, name = `Game ${universeId}`): Bookmark => ({
	universeId,
	rootPlaceId: universeId * 10,
	name,
})

test("bookmarks survive a round trip through settings", () => {
	const list = [game(1), game(2)]
	assert.deepEqual(parseBookmarks(serializeBookmarks(list)), list)
})

test("no bookmarks is stored as the empty default", () => {
	assert.equal(serializeBookmarks([]), "")
	assert.deepEqual(parseBookmarks(""), [])
})

test("broken or strange settings give an empty or cleaned list", () => {
	assert.deepEqual(parseBookmarks("not json"), [])
	assert.deepEqual(parseBookmarks('{"a":1}'), [])
	assert.deepEqual(parseBookmarks('[[1,10,"A"],[0,5,"bad"],[2,"x","bad"],[1,10,"again"],[3,30]]'), [
		{ universeId: 1, rootPlaceId: 10, name: "A" },
		{ universeId: 3, rootPlaceId: 30, name: "" },
	])
})

test("toggling adds to the front and takes out what is there", () => {
	const added = toggleBookmark([game(1)], game(2))
	assert.deepEqual(
		added.map((entry) => entry.universeId),
		[2, 1],
	)
	assert.deepEqual(
		toggleBookmark(added, game(1)).map((entry) => entry.universeId),
		[2],
	)
})

test("the list stops growing at its limit, dropping the oldest", () => {
	const full = Array.from({ length: MOST_BOOKMARKS }, (_, index) => game(index + 1))
	const next = toggleBookmark(full, game(9999))
	assert.equal(next.length, MOST_BOOKMARKS)
	assert.equal(next[0]!.universeId, 9999)
	assert.equal(next.at(-1)!.universeId, MOST_BOOKMARKS - 1)
})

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

test("the row goes right after Continue, with Roblox's game details kept", () => {
	const json: any = homeAnswer()
	const stats = new Map([[1, { name: "Fresh name", playerCount: 5, totalUpVotes: 9, totalDownVotes: 1 }]])

	assert.equal(addBookmarkRow(json, [game(1, "Old name"), game(2)], stats), true)
	assert.deepEqual(
		json.sorts.map((sort: any) => sort.topicId),
		[600000000, 100000000, 100000003, BOOKMARKS_TOPIC_ID, 100000008],
	)
	assert.deepEqual(
		json.sorts[3].recommendationList.map((item: any) => item.contentId),
		[1, 2],
	)
	assert.equal(json.contentMetadata.Game[1].name, "Fresh name")
	assert.equal(json.contentMetadata.Game[1].playerCount, 5)
	assert.equal(json.contentMetadata.Game[2].name, "Roblox's own copy")
})

test("without fresh numbers the saved name is used", () => {
	const json: any = homeAnswer()
	addBookmarkRow(json, [game(7, "Saved")], new Map())
	assert.equal(json.contentMetadata.Game[7].name, "Saved")
	assert.equal(json.contentMetadata.Game[7].rootPlaceId, 70)
})

test("no row without bookmarks, and never twice", () => {
	const json: any = homeAnswer()
	assert.equal(addBookmarkRow(json, [], new Map()), false)
	assert.equal(json.sorts.length, 4)
	addBookmarkRow(json, [game(1)], new Map())
	assert.equal(addBookmarkRow(json, [game(1)], new Map()), false)
	assert.equal(json.sorts.length, 5)
})

test("without Continue the row follows the first row", () => {
	const json: any = { sorts: [{ topicId: 600000000 }, { topicId: 100000000 }] }
	addBookmarkRow(json, [game(1)], new Map())
	assert.equal(json.sorts[1].topicId, BOOKMARKS_TOPIC_ID)
})
