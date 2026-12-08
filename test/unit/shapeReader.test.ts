import { test } from "node:test"
import assert from "node:assert/strict"
import { asId, bool, list, num, oneOf, opt, readPage, shape, str, type Read } from "@/api/check"

const readCreator = shape({ id: asId, type: oneOf(["User", "Group"]) })

const readGame = shape({
	id: asId,
	name: str,
	playing: opt(num, null),
	description: opt(str, ""),
	isFeatured: opt(bool),
	creator: opt(readCreator, null),
	tags: opt(list(str), []),
})

type Game = Read<typeof readGame>

test("shape keeps the fields it names and types them", () => {
	const game: Game | null = readGame({
		id: 1,
		name: "Crossroads",
		playing: 12,
		description: "d",
		isFeatured: true,
		creator: { id: 2, type: "Group", name: "dropped" },
		tags: ["a", 3, "b"],
		extra: "dropped",
	})

	assert.deepEqual(game, {
		id: 1,
		name: "Crossroads",
		playing: 12,
		description: "d",
		isFeatured: true,
		creator: { id: 2, type: "Group" },
		tags: ["a", "b"],
	})
})

test("missing optional fields fall back or are left out", () => {
	assert.deepEqual(readGame({ id: 1, name: "n", playing: null, creator: { id: 0, type: "User" } }), {
		id: 1,
		name: "n",
		playing: null,
		description: "",
		creator: null,
		tags: [],
	})
	assert.equal("isFeatured" in (readGame({ id: 1, name: "n" }) ?? {}), false)
})

test("a refused required field rejects the record, and a list skips it", () => {
	assert.equal(readGame({ id: "1", name: "n" }), null)
	assert.equal(readGame({ name: "n" }), null)
	assert.equal(readGame([]), null)
	assert.deepEqual(
		readPage({ data: [{ id: 1, name: "a" }, { id: 2 }, null], nextPageCursor: "c" }, readGame)?.items.map(
			(game) => game.id,
		),
		[1],
	)
})

test("inherited keys aren't read as fields", () => {
	assert.equal(shape({ constructor: str })({}), null)
})
