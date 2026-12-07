import { test } from "node:test"
import assert from "node:assert/strict"
import {
	buildRules,
	compileKeyword,
	gameSubject,
	isHidden,
	isRiskyPattern,
	itemSubject,
	MOST_KEYWORDS,
	parseCreatorGames,
	parseEntries,
	parseKeywords,
	serializeEntries,
	withEntry,
	withoutEntry,
	type HideLists,
	type HideSubject,
} from "@/features/hiding/rules"
import { packCells } from "@/features/hiding/gridCells"

const rules = (lists: Partial<HideLists>) => {
	const built = buildRules({ hidden: "", keywords: "", shown: "", creatorGames: "", ...lists })
	assert.ok(built)
	return built
}

const game = (
	id: number,
	name: string | null = "Some Game",
	creator: HideSubject["creator"] = null,
): HideSubject => ({
	kind: "game",
	id,
	name,
	creator,
})

test("entries round trip, newest first, without repeats or junk", () => {
	const list = parseEntries("e1, a2,b3,u4,c5,e1,x9,e,e1.5,a-2")
	assert.deepEqual(list, [
		{ kind: "game", id: 1 },
		{ kind: "asset", id: 2 },
		{ kind: "bundle", id: 3 },
		{ kind: "user", id: 4 },
		{ kind: "group", id: 5 },
	])
	assert.equal(serializeEntries(list), "e1,a2,b3,u4,c5")
	assert.deepEqual(parseEntries(undefined), [])
})

test("lists stop at their limit, and adding to a full one is refused", () => {
	assert.equal(parseEntries("e1,e2,e3", 2).length, 2)

	const full = parseEntries("e1,e2")
	assert.equal(withEntry(full, { kind: "game", id: 3 }, 2), null)
	assert.deepEqual(withEntry(full, { kind: "game", id: 2 }, 2), [
		{ kind: "game", id: 2 },
		{ kind: "game", id: 1 },
	])
	assert.deepEqual(withoutEntry(full, { kind: "game", id: 1 }), [{ kind: "game", id: 2 }])
})

test("nothing to hide builds no rules", () => {
	assert.equal(buildRules({ hidden: "", keywords: "", shown: "c1", creatorGames: "" }), null)
	assert.equal(buildRules({ hidden: "", keywords: "/[/", shown: "", creatorGames: "" }), null)
})

test("games and items are hidden by id, each kind apart", () => {
	const hide = rules({ hidden: "e10,a20,b30" })
	assert.equal(isHidden(hide, game(10)), true)
	assert.equal(isHidden(hide, game(11)), false)
	assert.equal(isHidden(hide, { kind: "asset", id: 20 }), true)
	assert.equal(isHidden(hide, { kind: "bundle", id: 20 }), false)
	assert.equal(isHidden(hide, { kind: "bundle", id: 30 }), true)
})

test("a hidden creator hides what it made, whether it comes with the answer or from its games list", () => {
	const hide = rules({
		hidden: "u7,c8",
		creatorGames: JSON.stringify({ u7: [1, [100, 101]], c8: [1, [200]], c9: [1, [300]] }),
	})

	assert.equal(isHidden(hide, game(100)), true)
	assert.equal(isHidden(hide, game(200)), true)
	// Only listed creators count, so a stale entry for another one does nothing.
	assert.equal(isHidden(hide, game(300)), false)
	assert.equal(isHidden(hide, game(5, "x", { kind: "user", id: 7 })), true)
	assert.equal(isHidden(hide, { kind: "asset", id: 1, creator: { kind: "group", id: 8 } }), true)
	assert.equal(isHidden(hide, { kind: "asset", id: 1, creator: { kind: "user", id: 8 } }), false)
})

test("keywords match anywhere in a name, in any case", () => {
	const hide = rules({ keywords: "Obby\n  tycoon  \n\n" })
	assert.equal(isHidden(hide, game(1, "Mega Fun OBBY!")), true)
	assert.equal(isHidden(hide, game(2, "Pizza Tycoon 2")), true)
	assert.equal(isHidden(hide, game(3, "Natural Disaster Survival")), false)
	assert.equal(isHidden(hide, game(4, null)), false)
})

test("patterns between slashes are regular expressions with their flags", () => {
	const hide = rules({ keywords: "/^free\\b/i\n/[0-9]{4,}/" })
	assert.equal(isHidden(hide, game(1, "FREE Robux")), true)
	assert.equal(isHidden(hide, game(2, "Get free stuff")), false)
	assert.equal(isHidden(hide, game(3, "Room 12345")), true)
	assert.equal(isHidden(hide, game(4, "Room 123")), false)
})

test("g and y flags don't make a pattern skip the next name", () => {
	const keyword = compileKeyword("/obby/gy")
	assert.equal(keyword.problem, null)
	assert.equal(keyword.matches("obby"), true)
	assert.equal(keyword.matches("obby"), true)
})

test("broken and risky patterns are reported and match nothing", () => {
	for (const [text, problem] of [
		["/[oops/", "Not a valid pattern"],
		["/x/q", "Unknown flag in q"],
		["/(a+)+$/", "Could be too slow, so it's left out"],
		["/(a|ab)*c/", "Could be too slow, so it's left out"],
		["/(.*a){12}/", "Could be too slow, so it's left out"],
		["/(\\w)\\1/", "Could be too slow, so it's left out"],
	] as const) {
		const keyword = compileKeyword(text)
		assert.equal(keyword.problem, problem, text)
		assert.equal(keyword.matches("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaab"), false, text)
	}
})

test("ordinary patterns aren't taken for risky ones", () => {
	assert.equal(isRiskyPattern("^free (robux|items)$"), false)
	assert.equal(isRiskyPattern("(ab)+c"), false)
	assert.equal(isRiskyPattern("[(a+)+]x"), false)
	assert.equal(isRiskyPattern("\\(a+\\)+"), false)
	assert.equal(isRiskyPattern("(a+)?b"), false)
})

test("a slash alone, or text with slashes inside, is plain text", () => {
	assert.equal(compileKeyword("/").matches("a / b"), true)
	assert.equal(compileKeyword("AC/DC").matches("ac/dc tribute"), true)
})

test("keywords are trimmed, deduplicated and capped", () => {
	assert.deepEqual(parseKeywords(" a \na\n\nb"), ["a", "b"])
	assert.equal(
		parseKeywords(Array.from({ length: 150 }, (_, i) => `k${i}`).join("\n")).length,
		MOST_KEYWORDS,
	)
	assert.equal(parseKeywords("x".repeat(500))[0]?.length, 100)
})

test("always shown wins over creators and keywords, but not over hiding the thing itself", () => {
	const hide = rules({
		hidden: "u7,e100",
		shown: "e101,c8,e100",
		keywords: "obby",
		creatorGames: JSON.stringify({ u7: [1, [101, 102]], c8: [1, [103]] }),
	})

	assert.equal(isHidden(hide, game(101, "obby")), false)
	assert.equal(isHidden(hide, game(102)), true)
	assert.equal(isHidden(hide, game(103, "Best Obby")), false)
	assert.equal(
		isHidden(hide, { kind: "asset", id: 1, name: "obby hat", creator: { kind: "group", id: 8 } }),
		false,
	)
	assert.equal(isHidden(hide, game(100)), true)
})

test("a shown creator keeps a game even when the game's other creator record is hidden", () => {
	const hide = rules({ hidden: "u7", shown: "c8", creatorGames: JSON.stringify({ c8: [1, [5]] }) })
	assert.equal(isHidden(hide, game(5, "x", { kind: "user", id: 7 })), false)
})

test("games are read from Home, Charts, search and recommendations alike", () => {
	assert.deepEqual(gameSubject({ universeId: 1, name: "A", creatorId: 2, creatorType: "Group" }), {
		kind: "game",
		id: 1,
		name: "A",
		creator: { kind: "group", id: 2 },
	})
	assert.deepEqual(gameSubject({ contentType: "Game", contentId: 3, creatorId: 0 }), {
		kind: "game",
		id: 3,
		name: null,
		creator: null,
	})
	assert.equal(gameSubject({ contentType: "Badge", contentId: 3 }), null)
	assert.equal(gameSubject(null), null)
})

test("items are read from the catalog's details", () => {
	assert.deepEqual(
		itemSubject({ id: 1, itemType: "Bundle", name: "B", creatorTargetId: 4, creatorType: "User" }),
		{ kind: "bundle", id: 1, name: "B", creator: { kind: "user", id: 4 } },
	)
	assert.deepEqual(itemSubject({ id: 2, itemType: "asset" }), {
		kind: "asset",
		id: 2,
		name: null,
		creator: null,
	})
	assert.equal(itemSubject({ id: 2, itemType: "Look" }), null)
	assert.equal(itemSubject({ id: "2", itemType: "Asset" }), null)
})

test("creator games from storage keep only what they should", () => {
	assert.deepEqual(parseCreatorGames("not json"), {})
	assert.deepEqual(
		parseCreatorGames(JSON.stringify({ u1: [5, [1, "2", -3, 4]], bad: [1, [1]], c2: "x" })),
		{
			u1: [5, [1, 4]],
		},
	)
})

const tile = (id: number, span?: { colSpan: number; rowSpan: number }) => ({
	id,
	poolPlacement: { poolIndex: id, cellIndex: -1, ...(span ? { span } : {}) },
})

const cellsOf = (configs: unknown[]) =>
	configs.map((config) => (config as { poolPlacement: { cellIndex: number } }).poolPlacement.cellIndex)

test("search's grid is packed again as Roblox packs it, big tiles included", () => {
	// Roblox's own layout: a 2 by 2 tile first, then small ones around it.
	const packed = packCells(
		[tile(0, { colSpan: 2, rowSpan: 2 }), tile(1), tile(2), tile(3), tile(4), tile(5)],
		4,
	)
	assert.deepEqual(cellsOf(packed!.configs), [0, 2, 3, 6, 7, 8])
	assert.equal(packed!.rows, 3)
})

test("with the big tile hidden, small ones fill the grid from the start", () => {
	const packed = packCells([tile(1), tile(2), tile(3), tile(4), tile(5)], 4)
	assert.deepEqual(cellsOf(packed!.configs), [0, 1, 2, 3, 4])
	assert.equal(packed!.rows, 2)
})

test("a big tile goes where it fits whole", () => {
	const packed = packCells([tile(1), tile(2), tile(3), tile(4, { colSpan: 2, rowSpan: 2 }), tile(5)], 4)
	assert.deepEqual(cellsOf(packed!.configs), [0, 1, 2, 4, 3])
})

test("tiles without a cell leave the grid as it was", () => {
	assert.equal(packCells([tile(1), { id: 2 }], 4), null)
	assert.equal(packCells([tile(1)], 0), null)
})
